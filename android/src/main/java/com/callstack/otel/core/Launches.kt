package com.callstack.otel.core

import android.os.Process
import android.util.Log
import io.opentelemetry.api.common.AttributeKey.longKey
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileLogRecordStorage
import io.opentelemetry.sdk.logs.SdkLoggerProvider
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.LogRecordExporter
import io.opentelemetry.sdk.resources.Resource
import java.io.File
import java.util.concurrent.TimeUnit

internal val PROCESS_PID = longKey("process.pid")

internal class Launches(bufferDir: File, private val resource: Resource) {
  private val folder = File(bufferDir, "launches")

  private fun storage() = FileLogRecordStorage.create(folder, LAUNCH_STORAGE)

  fun remember(session: LinkedSession) {
    SdkLoggerProvider.builder().setResource(resource)
      .addLogRecordProcessor { _, launch -> store(launch.toLogRecordData()) }.build()
      .get(DISTRO_NAME).logRecordBuilder()
      .setTimestamp(session.startTimestamp, TimeUnit.NANOSECONDS)
      .setAllAttributes(session.attributes)
      .setAttribute(PROCESS_PID, Process.myPid().toLong())
      .emit()
  }

  fun crashLogs(logs: LogRecordExporter): SdkLoggerProvider = SdkLoggerProvider.builder()
    .addLogRecordProcessor { _, record ->
      val pid = record.getAttribute(PROCESS_PID)
      val launch = find(pid, record.timestampEpochNanos) ?: return@addLogRecordProcessor
      record.setAllAttributes(launch.attributes)
      val stored = logs.export(listOf(CrashOfLaunch(record.toLogRecordData(), launch.resource)))
      if (stored.join(SEND_TIMEOUT_SECONDS, TimeUnit.SECONDS).isSuccess) forget(pid, record.timestampEpochNanos)
    }.build()

  @Synchronized private fun store(launch: LogRecordData) {
    try {
      storage().use { it.write(listOf(launch)) }
    } catch (e: Exception) {
      Log.w("RNOtel", "native crashes of this launch cannot be reported", e)
    }
  }

  @Synchronized private fun find(pid: Long?, crashedAtNanos: Long) =
    storage().use { it.flatten() }.lastOrNull { it.isLaunchOf(pid, crashedAtNanos) }

  @Synchronized private fun forget(pid: Long?, crashedAtNanos: Long) =
    storage().use { stored -> stored.removeAll { it.first().isLaunchOf(pid, crashedAtNanos) } }
}

private fun LogRecordData.isLaunchOf(pid: Long?, crashedAtNanos: Long) =
  attributes.get(PROCESS_PID) == pid && timestampEpochNanos <= crashedAtNanos

private class CrashOfLaunch(private val crash: LogRecordData, private val resource: Resource) : LogRecordData by crash {
  override fun getResource() = resource
  override fun getEventName() = crash.eventName
}
