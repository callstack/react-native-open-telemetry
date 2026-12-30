package com.callstack.otel.instrumentation

import android.app.ApplicationExitInfo
import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import com.callstack.otel.core.DISTRO_NAME
import com.callstack.otel.core.core
import io.opentelemetry.android.OpenTelemetryRum
import io.opentelemetry.android.instrumentation.AndroidInstrumentation
import io.opentelemetry.api.logs.Severity
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private const val KILLED_IN_BACKGROUND = "bg anr"
private const val UNANSWERED_INPUT = "Input dispatching timed out"
private val SUBJECT = Regex("^Subject: (.+)")
private val DUMP_TIME = Regex("(?m)^----- pid \\d+ at (.+) -----$")
private const val MAIN_THREAD = "\n\"main\" "

class AnrInstrumentation : AndroidInstrumentation {
  override val name = "anr"

  override fun install(context: Context, openTelemetryRum: OpenTelemetryRum) {
    if (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) return
    val logger = (previousLaunchesOf(openTelemetryRum.core) ?: return).get("$DISTRO_NAME/$name")
    readProcessExits(context, name) { exit ->
      val freeze = freezeBefore(exit) ?: return@readProcessExits
      logger.logRecordBuilder()
        .setEventName("device.anr")
        .setSeverity(Severity.ERROR)
        .setTimestamp(freeze.time)
        .setAttribute(PROCESS_PID, exit.pid.toLong())
        .setAttribute("exception.type", "anr")
        .setAttribute("exception.message", freeze.subject)
        .setAttribute("exception.stacktrace", freeze.stack)
        .emit()
    }
  }

  @RequiresApi(Build.VERSION_CODES.R)
  private fun freezeBefore(exit: ApplicationExitInfo): Freeze? {
    if (exit.reason == ApplicationExitInfo.REASON_CRASH_NATIVE) return null
    return try {
      exit.traceInputStream?.bufferedReader()?.use { freezeIn(it.readText(), exit.description) }
    } catch (e: Exception) {
      Log.w("RNOtel", "an app freeze could not be read", e)
      null
    }
  }

  private fun freezeIn(trace: String, exitDescription: String?): Freeze? {
    val subject = SUBJECT.find(trace)?.groupValues?.get(1)
    val wasVisible = subject?.startsWith(UNANSWERED_INPUT) ?: (exitDescription?.startsWith(KILLED_IN_BACKGROUND) != true)
    if (!wasVisible) return null
    val time = DUMP_TIME.find(trace)?.groupValues?.get(1) ?: return null
    val stackStart = trace.indexOf(MAIN_THREAD).takeIf { it >= 0 } ?: return null
    val format = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss[.nnnnnnnnn][Z]").withZone(ZoneId.systemDefault())
    return Freeze(subject, format.parse(time, Instant::from), trace.substring(stackStart + 1).substringBefore("\n\n"))
  }
}

private class Freeze(val subject: String?, val time: Instant, val stack: String)
