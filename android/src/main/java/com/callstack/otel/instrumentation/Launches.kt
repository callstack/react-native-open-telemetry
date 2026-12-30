package com.callstack.otel.instrumentation

import android.os.Process
import android.util.Log
import com.callstack.otel.core.DISTRO_NAME
import com.callstack.otel.core.LinkedSession
import com.callstack.otel.core.NEVER_EXPIRE_MILLIS
import com.callstack.otel.core.OtelCore
import com.callstack.otel.core.SEND_TIMEOUT_SECONDS
import com.callstack.otel.core.batchStorage
import io.opentelemetry.android.session.Session
import io.opentelemetry.android.session.SessionObserver
import io.opentelemetry.api.common.AttributeKey.longKey
import io.opentelemetry.api.logs.LoggerProvider
import io.opentelemetry.contrib.disk.buffering.storage.impl.FileLogRecordStorage
import io.opentelemetry.sdk.logs.SdkLoggerProvider
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.resources.Resource
import java.io.File
import java.util.concurrent.TimeUnit

internal val PROCESS_PID = longKey("process.pid")
private const val MAX_LAUNCH_BYTES = 64 * 1024
private val LAUNCH_STORAGE = batchStorage().setMaxFileAgeForReadMillis(NEVER_EXPIRE_MILLIS)
  .setMaxFileSize(MAX_LAUNCH_BYTES).setMaxFolderSize(2 * MAX_LAUNCH_BYTES).build()

private var previousLaunches: LoggerProvider? = null

internal fun previousLaunchesOf(core: OtelCore): LoggerProvider? = previousLaunches ?: core.bufferedLogs?.let { logs ->
  val launches = Launches(File(core.instrumentationDir, "launches"), core.resource)
  core.sessions.addObserver(object : SessionObserver {
    override fun onSessionStarted(newSession: Session, previousSession: Session) {
      if (OtelCore.instance === core) launches.remember(newSession as LinkedSession)
    }
    override fun onSessionEnded(session: Session) {}
  })
  launches.previousLaunchLogs(logs::exportNow).also { previousLaunches = it }
}

private class Launches(private val folder: File, private val resource: Resource) {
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

  fun previousLaunchLogs(send: (LogRecordData, Resource) -> CompletableResultCode): SdkLoggerProvider = SdkLoggerProvider.builder()
    .addLogRecordProcessor { _, record ->
      val pid = record.getAttribute(PROCESS_PID)
      val launch = find(pid, record.timestampEpochNanos) ?: return@addLogRecordProcessor
      record.setAllAttributes(launch.attributes)
      val sent = send(record.toLogRecordData(), launch.resource)
      if (sent.join(SEND_TIMEOUT_SECONDS, TimeUnit.SECONDS).isSuccess) forget(pid, record.timestampEpochNanos)
    }.build()

  @Synchronized private fun store(launch: LogRecordData) {
    try {
      storage().use { it.write(listOf(launch)) }
    } catch (e: Exception) {
      Log.w("RNOtel", "native crashes and freezes of this launch cannot be reported", e)
    }
  }

  @Synchronized private fun find(pid: Long?, atNanos: Long) =
    storage().use { it.flatten() }.lastOrNull { it.isLaunchOf(pid, atNanos) }

  @Synchronized private fun forget(pid: Long?, atNanos: Long) =
    storage().use { stored -> stored.removeAll { it.first().isLaunchOf(pid, atNanos) } }
}

private fun LogRecordData.isLaunchOf(pid: Long?, atNanos: Long) =
  attributes.get(PROCESS_PID) == pid && timestampEpochNanos <= atNanos
