package opentelemetry.example

import android.app.Application
import com.callstack.otel.RNOtel
import java.io.File

internal fun Application.startOtel() {
  if (testOption("declined-before-start") != null) RNOtel.disable()
  RNOtel.start(this) {
    serviceName = "verify"
    serviceVersion = testOption("service-version")
    traceRatio = testOption("trace-ratio")?.toDouble() ?: 1.0
    enabled = testOption("enabled") != "off"
    ignoreUrls = listOf("*/echo?ignored")
    testOption("propagate-urls")?.let { propagateTraceHeaderCorsUrls = listOf(it) }
    session { sampleRatio = testOption("session-sample-ratio")?.toDouble() ?: 1.0 }
    diskBuffering { enabled = testOption("disk-buffering") != "off" }
    export {
      headers = mapOf("x-api-key" to "test")
      traces { url = testOption("export-url") ?: "http://10.0.2.2:4318/v1/traces" }
      if (testOption("logs") != "off") logs { url = "http://10.0.2.2:4318/v1/logs" }
      if (testOption("metrics") != "off") metrics {
        url = "http://10.0.2.2:4318/v1/metrics"
        headers = mapOf("x-dataset" to "test")
      }
    }
  }
  if (testOption("accepted-at-launch") != null) RNOtel.enable()
  RNOtel.tracer("opentelemetry.example")
}

private fun Application.testOption(name: String): String? =
  if (!BuildConfig.OTEL_TEST_MODE) null
  else File(getExternalFilesDir(null), "otel-$name").takeIf { it.exists() }?.readText()?.trim()
