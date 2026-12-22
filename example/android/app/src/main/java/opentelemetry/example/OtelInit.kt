package opentelemetry.example

import android.app.Application
import com.callstack.otel.RNOtel
import java.io.File

internal fun Application.startOtel() {
  RNOtel.start(this) {
    serviceName = "verify"
    serviceVersion = testOption("version")
    traceRatio = testOption("trace-ratio")?.toDouble() ?: 1.0
    ignoreUrls = listOf("*/echo?ignored", "*ignored=*")
    testOption("propagate-urls")?.let { propagateTraceHeaderCorsUrls = listOf(it) }
    session { sampleRatio = testOption("session-sample-ratio")?.toDouble() ?: 1.0 }
    export {
      headers = mapOf("x-api-key" to "test")
      traces { url = testOption("export-url") ?: "http://10.0.2.2:4352/v1/traces" }
      logs { url = "http://10.0.2.2:4352/v1/logs" }
    }
  }
  RNOtel.tracer("opentelemetry.example")
}

private fun Application.testOption(name: String): String? =
  if (!BuildConfig.OTEL_TEST_MODE) null
  else File(getExternalFilesDir(null), "otel-$name").takeIf { it.exists() }?.readText()?.trim()
