package com.callstack.otel.core

import android.content.Context
import com.facebook.react.common.JavascriptException
import io.opentelemetry.android.instrumentation.crash.CrashReporterInstrumentation
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.logs.Logger
import io.opentelemetry.api.logs.LoggerBuilder
import io.opentelemetry.api.logs.LoggerProvider
import io.opentelemetry.api.logs.Severity
import java.util.concurrent.TimeUnit

object CrashReporting {
  @Volatile var jsReportedFatalError = false

  internal fun install(context: Context, stored: LoggerProvider, sessions: SessionManager) {
    val crashLogs = LoggerProvider { scope ->
      object : LoggerBuilder by stored.loggerBuilder(scope) {
        override fun build() = Logger {
          stored.get(scope).logRecordBuilder()
            .setTimestamp(DeviceClock.now(), TimeUnit.NANOSECONDS)
            .setSeverity(Severity.FATAL)
            .setAllAttributes(sessions.current().attributes)
        }
      }
    }
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    CrashReporterInstrumentation().install(context, Rum(logsOnly(crashLogs), sessions))
    val reporter = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      try {
        val isReported = jsReportedFatalError && error is JavascriptException
        (if (isReported || OtelCore.instance == null) previous else reporter)?.uncaughtException(thread, error)
      } catch (_: Throwable) {
        previous?.uncaughtException(thread, error)
      }
    }
  }
}

internal fun logsOnly(logs: LoggerProvider) = object : OpenTelemetry by OpenTelemetry.noop() {
  override fun getLogsBridge() = logs
}
