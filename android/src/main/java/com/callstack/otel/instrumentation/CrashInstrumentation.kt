package com.callstack.otel.instrumentation

import android.content.Context
import com.callstack.otel.core.CoreRum
import com.callstack.otel.core.DeviceClock
import com.callstack.otel.core.OtelCore
import com.callstack.otel.core.core
import com.callstack.otel.core.crashesForNextLaunch
import com.facebook.react.common.JavascriptException
import io.opentelemetry.android.OpenTelemetryRum
import io.opentelemetry.android.instrumentation.AndroidInstrumentation
import io.opentelemetry.android.instrumentation.crash.CrashReporterInstrumentation
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.logs.Logger
import io.opentelemetry.api.logs.LoggerBuilder
import io.opentelemetry.api.logs.LoggerProvider
import io.opentelemetry.api.logs.Severity
import io.opentelemetry.sdk.logs.SdkLoggerProvider
import java.util.concurrent.TimeUnit

class CrashInstrumentation : AndroidInstrumentation {
  override val name = "crash"

  override fun install(context: Context, openTelemetryRum: OpenTelemetryRum) {
    val core = openTelemetryRum.core
    val stored = SdkLoggerProvider.builder().setResource(core.resource)
      .addLogRecordProcessor(crashesForNextLaunch(core.bufferDir, core.bufferedLogs ?: return)).build()
    reportUncaughtExceptions(context, stored, core)
    NativeCrashInstrumentation().install(context, openTelemetryRum)
  }

  private fun reportUncaughtExceptions(context: Context, stored: LoggerProvider, core: OtelCore) {
    val crashLogs = LoggerProvider { scope ->
      object : LoggerBuilder by stored.loggerBuilder(scope) {
        override fun build() = Logger {
          stored.get(scope).logRecordBuilder()
            .setTimestamp(DeviceClock.now(), TimeUnit.NANOSECONDS)
            .setSeverity(Severity.FATAL)
            .setAllAttributes(core.sessions.current().attributes)
        }
      }
    }
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    CrashReporterInstrumentation().install(context, CoreRum(core, logsOnly(crashLogs)))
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

  companion object {
    @Volatile var jsReportedFatalError = false
  }
}

private fun logsOnly(logs: LoggerProvider) = object : OpenTelemetry by OpenTelemetry.noop() {
  override fun getLogsBridge() = logs
}
