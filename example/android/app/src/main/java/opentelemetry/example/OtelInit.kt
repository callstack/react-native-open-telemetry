package opentelemetry.example

import android.app.Application
import com.callstack.otel.RNOtel
import com.callstack.otel.instrumentation.AnrInstrumentation
import com.callstack.otel.instrumentation.AppStartInstrumentation
import com.callstack.otel.instrumentation.CrashInstrumentation
import com.callstack.otel.instrumentation.LifecycleInstrumentation
import com.callstack.otel.instrumentation.SessionInstrumentation
import io.opentelemetry.sdk.metrics.data.AggregationTemporality
import java.io.File
import kotlin.time.Duration

internal fun Application.startOtel() {
  if (testOption("start") == "later") return
  RNOtel.start(this) {
    serviceName = "verify"
    serviceVersion = testOption("service-version")
    traceRatio = testOption("trace-ratio")?.toDouble() ?: 1.0
    ignoreUrls = listOf("*/echo?ignored")
    testOption("propagate-urls")?.let { propagateTraceHeaderCorsUrls = listOf(it) }
    session { sampleRatio = testOption("session-sample-ratio")?.toDouble() ?: 1.0 }
    diskBuffering { enabled = testOption("disk-buffering") != "off" }
    instrumentations = listOf(LifecycleInstrumentation(), CrashInstrumentation(), AnrInstrumentation(), AppStartInstrumentation(), SessionInstrumentation())
      .filter { it.name in (testOption("instrumentations")?.split(",") ?: listOf(it.name)) }
    export {
      headers = mapOf("x-api-key" to "test")
      timeout = testOption("timeout")?.let(Duration::parse)
      traces { url = testOption("export-url") ?: "http://10.0.2.2:4318/v1/traces" }
      if (testOption("logs") != "off") logs { url = "http://10.0.2.2:4318/v1/logs" }
      if (testOption("metrics") != "off") metrics {
        url = "http://10.0.2.2:4318/v1/metrics"
        headers = mapOf("x-dataset" to "test")
        compression = testOption("metrics-compression")
        if (testOption("temporality") == "delta") temporalityPreference = AggregationTemporality.DELTA
      }
    }
  }
  RNOtel.tracer("opentelemetry.example")
}

private fun Application.testOption(name: String): String? =
  if (!BuildConfig.OTEL_TEST_MODE) null
  else File(getExternalFilesDir(null), "otel-$name").takeIf { it.exists() }?.readText()?.trim()
