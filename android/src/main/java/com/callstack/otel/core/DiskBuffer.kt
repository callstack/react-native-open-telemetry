package com.callstack.otel.core

import android.util.Log
import io.opentelemetry.context.Context
import io.opentelemetry.contrib.disk.buffering.storage.SignalStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileLogRecordStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileMetricStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileSpanStorage
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileStorageConfiguration
import io.opentelemetry.exporter.internal.FailedExportException.HttpExportException
import io.opentelemetry.exporter.internal.RetryUtil
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.LogRecordProcessor
import io.opentelemetry.sdk.logs.ReadWriteLogRecord
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.LogRecordExporter
import io.opentelemetry.sdk.metrics.data.MetricData
import io.opentelemetry.sdk.metrics.export.AggregationTemporalitySelector
import io.opentelemetry.sdk.metrics.export.MetricExporter
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.export.SpanExporter
import java.io.File
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.ThreadPoolExecutor.DiscardPolicy
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

private const val FIRST_SEND_SECONDS = 1L
private const val SEND_EVERY_SECONDS = 10L
private const val SEND_TIMEOUT_SECONDS = 30L
private const val MAX_BATCH_BYTES = 4 * 1024 * 1024
private const val EVICT_ABOVE_BYTES = 10 * 1024 * 1024
private const val MAX_FILE_AGE_FOR_READ_MILLIS = 18L * 60 * 60 * 1000
private const val NEVER_EXPIRE_MILLIS = Long.MAX_VALUE / 2

private val BATCH_FILE_NAME = Regex("\\d+")

private fun storage() = FileStorageConfiguration.builder().setDeleteItemsOnIteration(false)
  .setMaxFileSize(MAX_BATCH_BYTES).setMaxFolderSize(EVICT_ABOVE_BYTES + MAX_BATCH_BYTES)
  .setMaxFileAgeForReadMillis(MAX_FILE_AGE_FOR_READ_MILLIS)

private val STORAGE = storage().build()
private val CRASH_STORAGE = storage().setMaxFileAgeForReadMillis(NEVER_EXPIRE_MILLIS).build()

private fun evictOldestBatches(folder: File) {
  val batches = folder.listFiles { file -> file.isFile && BATCH_FILE_NAME.matches(file.name) }?.sortedBy { it.name } ?: return
  var size = batches.sumOf { it.length() }
  for (batch in batches) {
    if (size <= EVICT_ABOVE_BYTES) break
    val length = batch.length()
    if (batch.delete()) size -= length
  }
}

internal fun deleteBuffers(cacheDir: File) {
  deleteOnCleanupThread(cacheDir, listOf("spans", "logs", "metrics", "crashes"))
}

internal fun deleteSignalBuffers(cacheDir: File, config: CoreConfig) {
  val folders = buildList {
    if (config.traces == null) add("spans")
    if (config.logs == null) {
      add("logs")
      add("crashes")
    }
    if (config.metrics == null) add("metrics")
  }
  if (folders.isNotEmpty()) deleteOnCleanupThread(cacheDir, folders)
}

private fun deleteOnCleanupThread(cacheDir: File, folders: List<String>) {
  thread(name = "RNOtel disk buffer cleanup") { for (name in folders) File(cacheDir, "opentelemetry/$name").deleteRecursively() }
}

private class DiskBuffer<T : Any>(
  private val folder: File,
  private val openStorage: () -> SignalStorage<T>,
  private val maxFileAgeMillis: Long,
  private val send: (Collection<T>) -> CompletableResultCode,
  sendOnlyAtStart: Boolean = false,
) {
  private val openOrWrite = Any()
  private var closed = false
  private val sendQueued = AtomicBoolean()
  private val worker = ScheduledThreadPoolExecutor(1, { Thread(it, "RNOtel disk buffer").apply { isDaemon = true } }, DiscardPolicy())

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

  fun close() {
    synchronized(openOrWrite) {
      closed = true
      worker.shutdownNow()
    }
  }

  private fun open() = if (closed) null else openStorage()

  fun store(items: Collection<T>): Boolean = try {
    synchronized(openOrWrite) { evictOldestBatches(folder); open()?.use { it.write(items).isSuccess } ?: false }.also { waitForNextFileName() }
  } catch (e: Exception) {
    Log.w("RNOtel", "disk buffer unavailable", e)
    false
  }

  private fun waitForNextFileName() = Thread.sleep(1)

  private fun sendStored(): Boolean = try {
    synchronized(openOrWrite) { if (!closed) purgeExpired(); open() }?.use { storage ->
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

  private fun purgeExpired() {
    val now = System.currentTimeMillis()
    folder.listFiles()?.forEach { file ->
      val createdMillis = file.name.toLongOrNull() ?: return@forEach
      if (now > createdMillis + maxFileAgeMillis) file.delete()
    }
  }

  private fun isDone(result: CompletableResultCode): Boolean {
    val status = (result.failureThrowable as? HttpExportException)?.response?.statusCode
    return result.isSuccess || (status != null && status !in RetryUtil.retryableHttpResponseCodes())
  }
}

internal class BufferedSpanExporter(dir: File, private val http: SpanExporter) : SpanExporter {
  private val folder = File(dir, "spans")
  private val buffer = DiskBuffer(folder, { FileSpanStorage.create(folder, STORAGE) }, MAX_FILE_AGE_FOR_READ_MILLIS, http::export)
  override fun export(spans: Collection<SpanData>) = buffer.export(spans)
  override fun flush() = buffer.flush()
  override fun shutdown(): CompletableResultCode = http.shutdown().also { buffer.close() }
}

internal class BufferedLogExporter(dir: File, private val http: LogRecordExporter) : LogRecordExporter {
  private val folder = File(dir, "logs")
  private val buffer = DiskBuffer(folder, { FileLogRecordStorage.create(folder, STORAGE) }, MAX_FILE_AGE_FOR_READ_MILLIS, http::export)
  override fun export(logs: Collection<LogRecordData>) = buffer.export(logs)
  override fun flush() = buffer.flush()
  override fun shutdown(): CompletableResultCode = http.shutdown().also { buffer.close() }
}

internal fun crashesForNextLaunch(dir: File, logs: LogRecordExporter): LogRecordProcessor {
  val folder = File(dir, "crashes")
  val buffer = DiskBuffer(folder, { FileLogRecordStorage.create(folder, CRASH_STORAGE) }, NEVER_EXPIRE_MILLIS, logs::export, sendOnlyAtStart = true)
  return object : LogRecordProcessor {
    override fun onEmit(context: Context, crash: ReadWriteLogRecord) { buffer.store(listOf(crash.toLogRecordData())) }
    override fun shutdown(): CompletableResultCode = CompletableResultCode.ofSuccess().also { buffer.close() }
  }
}

internal class BufferedMetricExporter(dir: File, private val http: MetricExporter) :
  MetricExporter, AggregationTemporalitySelector by http {
  private val folder = File(dir, "metrics")
  private val buffer = DiskBuffer(folder, { FileMetricStorage.create(folder, STORAGE) }, MAX_FILE_AGE_FOR_READ_MILLIS, http::export)
  override fun export(metrics: Collection<MetricData>) = buffer.export(metrics)
  override fun flush() = buffer.flush()
  override fun shutdown(): CompletableResultCode = http.shutdown().also { buffer.close() }
}