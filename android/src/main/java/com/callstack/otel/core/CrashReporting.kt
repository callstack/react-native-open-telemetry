package com.callstack.otel.core

import android.content.Context
import com.facebook.react.common.JavascriptException
import io.opentelemetry.android.instrumentation.crash.CrashReporterInstrumentation
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.logs.Logger
import io.opentelemetry.api.logs.LoggerBuilder
import io.opentelemetry.api.logs.LoggerProvider
import io.opentelemetry.api.logs.Severity
import java.util.concurrent.TimeUnit

object CrashReporting {
  @Volatile var jsReportedFatalError = false

  internal fun install(context: Context, stored: () -> LoggerProvider?, sessions: SessionManager) {
    val crashLogs = LoggerProvider { scope ->
      object : LoggerBuilder by LoggerProvider.noop().loggerBuilder(scope) {
        override fun build() = Logger {
          (stored() ?: LoggerProvider.noop()).get(scope).logRecordBuilder()
            .setTimestamp(DeviceClock.now(), TimeUnit.NANOSECONDS)
            .setSeverity(Severity.FATAL)
            .setAllAttributes(sessions.current()?.attributes ?: Attributes.empty())
        }
      }
    }
    val openTelemetry = object : OpenTelemetry by OpenTelemetry.noop() {
      override fun getLogsBridge() = crashLogs
    }
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    CrashReporterInstrumentation().install(context, Rum(openTelemetry, sessions))
    val reporter = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      try {
        val isReported = jsReportedFatalError && error is JavascriptException
        (if (isReported) previous else reporter)?.uncaughtException(thread, error)
      } catch (_: Throwable) {
        previous?.uncaughtException(thread, error)
      }
    }
  }
}
