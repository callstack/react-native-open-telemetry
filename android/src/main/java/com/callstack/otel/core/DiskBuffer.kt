package com.callstack.otel.core

import io.opentelemetry.contrib.disk.buffering.storage.SignalStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileLogRecordStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileSpanStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileStorageConfiguration
import io.opentelemetry.exporter.internal.FailedExportException.HttpExportException
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.LogRecordExporter
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.export.SpanExporter
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private val RETRYABLE = setOf(429, 502, 503, 504)
private const val SEND_EVERY_SECONDS = 10L
private const val SEND_TIMEOUT_SECONDS = 30L

internal class DiskBuffer<T : Any>(
  private val open: () -> SignalStorage<T>,
  private val send: (Collection<T>) -> CompletableResultCode,
) {
  private val worker = Executors.newSingleThreadScheduledExecutor { Thread(it, "RNOtel disk buffer").apply { isDaemon = true } }
  private val stored by lazy { open().iterator() }
  private var unsent: Collection<T>? = null

  init {
    worker.scheduleWithFixedDelay(::sendStored, 0, SEND_EVERY_SECONDS, TimeUnit.SECONDS)
  }

  fun export(items: Collection<T>): CompletableResultCode {
    val written = open().use { it.write(items) }
    Thread.sleep(1)
    if (!written.isSuccess) return send(items)
    worker.execute(::sendStored)
    return written
  }

  fun flush() = CompletableResultCode().also { result ->
    worker.execute { if (sendStored()) result.succeed() else result.fail() }
  }

  private fun sendStored(): Boolean {
    try {
      while (true) {
        val batch = unsent ?: (if (stored.hasNext()) stored.next() else return true).also { unsent = it }
        if (!accepted(send(batch).join(SEND_TIMEOUT_SECONDS, TimeUnit.SECONDS))) return false
        stored.remove()
        unsent = null
      }
    } catch (e: Exception) {
      android.util.Log.e("RNOtel", "disk buffer", e)
      return false
    }
  }

  private fun accepted(result: CompletableResultCode): Boolean {
    val status = (result.failureThrowable as? HttpExportException)?.response?.statusCode
    return result.isSuccess || (status != null && status !in RETRYABLE)
  }
}

private val storage = FileStorageConfiguration.builder().setDeleteItemsOnIteration(false).setMaxFileSize(4 * 1024 * 1024).build()

internal class BufferedSpanExporter(dir: File, private val http: SpanExporter) : SpanExporter {
  private val buffer = DiskBuffer({ FileSpanStorage.create(File(dir, "spans"), storage) }, http::export)
  override fun export(spans: Collection<SpanData>) = buffer.export(spans)
  override fun flush() = buffer.flush()
  override fun shutdown(): CompletableResultCode = http.shutdown()
}

internal class BufferedLogExporter(dir: File, private val http: LogRecordExporter) : LogRecordExporter {
  private val buffer = DiskBuffer({ FileLogRecordStorage.create(File(dir, "logs"), storage) }, http::export)
  override fun export(logs: Collection<LogRecordData>) = buffer.export(logs)
  override fun flush() = buffer.flush()
  override fun shutdown(): CompletableResultCode = http.shutdown()
}
