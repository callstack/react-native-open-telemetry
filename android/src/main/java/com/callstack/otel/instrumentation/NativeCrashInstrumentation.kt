package com.callstack.otel.instrumentation

import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import com.abovevacant.epitaph.core.Tombstone
import com.abovevacant.epitaph.wire.TombstoneDecoder
import com.callstack.otel.core.DISTRO_NAME
import com.callstack.otel.core.core
import io.opentelemetry.android.OpenTelemetryRum
import io.opentelemetry.android.instrumentation.AndroidInstrumentation
import io.opentelemetry.api.logs.Logger
import io.opentelemetry.api.logs.Severity
import java.util.Locale
import java.util.concurrent.TimeUnit

private val SIGNAL_NAMES = mapOf(4 to "SIGILL", 5 to "SIGTRAP", 6 to "SIGABRT", 7 to "SIGBUS", 8 to "SIGFPE", 11 to "SIGSEGV", 31 to "SIGSYS")
private const val NDK_STACK_HEADER = "*** *** *** *** *** *** *** *** *** *** *** *** *** *** *** ***"
private const val APP_SURVIVED = "recoverable_crash"

internal class NativeCrashInstrumentation : AndroidInstrumentation {
  override val name = "native-crash"

  override fun install(context: Context, openTelemetryRum: OpenTelemetryRum) {
    val logger = (previousLaunchesOf(openTelemetryRum.core) ?: return).get("$DISTRO_NAME/$name")
    readProcessExits(context, name) {
      if (it.reason == ApplicationExitInfo.REASON_CRASH_NATIVE && it.description != APP_SURVIVED) report(it, logger)
    }
  }

  @RequiresApi(Build.VERSION_CODES.R)
  private fun report(crash: ApplicationExitInfo, logger: Logger) {
    val tombstone = tombstoneOf(crash)
    val signal = tombstone?.signal?.name ?: SIGNAL_NAMES[crash.status] ?: "${crash.status}"
    logger.logRecordBuilder()
      .setEventName("app.crash")
      .setSeverity(Severity.FATAL)
      .setTimestamp(crash.timestamp, TimeUnit.MILLISECONDS)
      .setAttribute(PROCESS_PID, crash.pid.toLong())
      .setAttribute("exception.type", signal)
      .setAttribute("exception.message", tombstone?.let(::reasonOf) ?: "Native crash signal $signal (${crash.status})")
      .apply { tombstone?.let { setAttribute("exception.stacktrace", stackOf(it)) } }
      .emit()
  }

  @RequiresApi(Build.VERSION_CODES.R)
  private fun tombstoneOf(crash: ApplicationExitInfo): Tombstone? = try {
    crash.traceInputStream?.use(TombstoneDecoder::decode)?.takeIf { it.hasSignal() }
  } catch (e: Exception) {
    Log.w("RNOtel", "a native crash is reported without its stack", e)
    null
  }

  private fun reasonOf(tombstone: Tombstone) =
    tombstone.abortMessage.ifEmpty { tombstone.causes.firstOrNull()?.humanReadable }

  private fun stackOf(tombstone: Tombstone) = buildString {
    val thread = tombstone.threads[tombstone.tid]
    val signal = tombstone.signal
    val faultAddress = if (signal.hasFaultAddress) "0x%x".format(Locale.ROOT, signal.faultAddress) else "--------"
    appendLine(NDK_STACK_HEADER)
    appendLine("Build fingerprint: '${tombstone.buildFingerprint}'")
    appendLine("ABI: '${tombstone.arch.name.lowercase()}'")
    appendLine("pid: ${tombstone.pid}, tid: ${tombstone.tid}, name: ${thread?.name}")
    appendLine("signal ${signal.number} (${signal.name}), code ${signal.code} (${signal.codeName}), fault addr $faultAddress")
    appendLine("backtrace:")
    thread?.backtrace?.forEachIndexed { i, frame ->
      append("      #%02d pc %016x  %s".format(Locale.ROOT, i, frame.relPc, frame.fileName))
      if (frame.fileMapOffset != 0L) append(" (offset 0x%x)".format(frame.fileMapOffset))
      if (frame.functionName.isNotEmpty()) append(" (${frame.functionName}+${frame.functionOffset})")
      if (frame.buildId.isNotEmpty()) append(" (BuildId: ${frame.buildId})")
      appendLine()
    }
  }
}
