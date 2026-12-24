package com.callstack.otel.core

import android.util.Log
import io.opentelemetry.contrib.disk.buffering.storage.SignalStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileLogRecordStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileMetricStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileSpanStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileStorageConfiguration
import io.opentelemetry.exporter.internal.FailedExportException.HttpExportException
import io.opentelemetry.exporter.internal.RetryUtil
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.LogRecordProcessor
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.LogRecordExporter
import io.opentelemetry.sdk.metrics.data.MetricData
import io.opentelemetry.sdk.metrics.export.AggregationTemporalitySelector
import io.opentelemetry.sdk.metrics.export.MetricExporter
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.export.SpanExporter
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

private const val FIRST_SEND_SECONDS = 1L
private const val SEND_EVERY_SECONDS = 10L
private const val SEND_TIMEOUT_SECONDS = 30L
private const val MAX_BATCH_BYTES = 4 * 1024 * 1024
private const val EVICT_ABOVE_BYTES = 10 * 1024 * 1024

private fun storage() = FileStorageConfiguration.builder().setDeleteItemsOnIteration(false)
  .setMaxFileSize(MAX_BATCH_BYTES).setMaxFolderSize(EVICT_ABOVE_BYTES + MAX_BATCH_BYTES)

private val STORAGE = storage().build()
private val CRASH_STORAGE = storage().setMaxFileAgeForReadMillis(Long.MAX_VALUE / 2).build()

internal fun deleteBuffers(cacheDir: File) {
  thread(name = "RNOtel disk buffer cleanup") { for (name in listOf("spans", "logs", "metrics", "crashes")) File(cacheDir, "opentelemetry/$name").deleteRecursively() }
}

private class DiskBuffer<T : Any>(
  private val openStorage: () -> SignalStorage<T>,
  private val send: (Collection<T>) -> CompletableResultCode,
  sendOnlyAtStart: Boolean = false,
) {
  private val openOrWrite = Any()
  private val sendQueued = AtomicBoolean()
  private val worker = Executors.newSingleThreadScheduledExecutor { Thread(it, "RNOtel disk buffer").apply { isDaemon = true } }

  init {
    if (sendOnlyAtStart) worker.apply { schedule(::sendStored, FIRST_SEND_SECONDS, TimeUnit.SECONDS) }.shutdown()
    else worker.scheduleWithFixedDelay(::sendStored, FIRST_SEND_SECONDS, SEND_EVERY_SECONDS, TimeUnit.SECONDS)
  }

  fun export(items: Collection<T>): CompletableResultCode {
    if (!store(items)) return send(items)
    if (sendQueued.compareAndSet(false, true)) worker.execute { sendQueued.set(false); sendStored() }
    return CompletableResultCode.ofSuccess()
  }

  fun flush() = CompletableResultCode().also { result ->
    worker.execute { if (sendStored()) result.succeed() else result.fail() }
  }

  fun store(items: Collection<T>): Boolean = try {
    synchronized(openOrWrite) { openStorage().use { it.write(items).isSuccess } }.also { waitForNextFileName() }
  } catch (e: Exception) {
    Log.w("RNOtel", "disk buffer unavailable", e)
    false
  }

  private fun waitForNextFileName() = Thread.sleep(1)

  private fun sendStored(): Boolean = try {
    synchronized(openOrWrite) { openStorage() }.use { storage ->
      val stored = storage.iterator()
      while (stored.hasNext()) {
        if (!isDone(send(stored.next()).join(SEND_TIMEOUT_SECONDS, TimeUnit.SECONDS))) return false
        stored.remove()
      }
    }
    true
  } catch (e: Exception) {
    Log.w("RNOtel", "disk buffer could not be read", e)
    false
  }

  private fun isDone(result: CompletableResultCode): Boolean {
    val status = (result.failureThrowable as? HttpExportException)?.response?.statusCode
    return result.isSuccess || (status != null && status !in RetryUtil.retryableHttpResponseCodes())
  }
}

internal class BufferedSpanExporter(dir: File, private val http: SpanExporter) : SpanExporter {
  private val buffer = DiskBuffer({ FileSpanStorage.create(File(dir, "spans"), STORAGE) }, http::export)
  override fun export(spans: Collection<SpanData>) = buffer.export(spans)
  override fun flush() = buffer.flush()
  override fun shutdown(): CompletableResultCode = http.shutdown()
}

internal class BufferedLogExporter(dir: File, private val http: LogRecordExporter) : LogRecordExporter {
  private val buffer = DiskBuffer({ FileLogRecordStorage.create(File(dir, "logs"), STORAGE) }, http::export)
  override fun export(logs: Collection<LogRecordData>) = buffer.export(logs)
  override fun flush() = buffer.flush()
  override fun shutdown(): CompletableResultCode = http.shutdown()
}

internal fun crashesForNextLaunch(dir: File, logs: LogRecordExporter): LogRecordProcessor {
  val buffer = DiskBuffer({ FileLogRecordStorage.create(File(dir, "crashes"), CRASH_STORAGE) }, logs::export, sendOnlyAtStart = true)
  return LogRecordProcessor { _, crash -> buffer.store(listOf(crash.toLogRecordData())) }
}

internal class BufferedMetricExporter(dir: File, private val http: MetricExporter) :
  MetricExporter, AggregationTemporalitySelector by http {
  private val buffer = DiskBuffer({ FileMetricStorage.create(File(dir, "metrics"), STORAGE) }, http::export)
  override fun export(metrics: Collection<MetricData>) = buffer.export(metrics)
  override fun flush() = buffer.flush()
  override fun shutdown(): CompletableResultCode = http.shutdown()
}
