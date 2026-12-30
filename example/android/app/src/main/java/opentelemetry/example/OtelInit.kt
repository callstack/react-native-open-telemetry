package opentelemetry.example

import android.app.Application
import com.callstack.otel.RNOtel
import com.callstack.otel.RNOtelConfig
import com.callstack.otel.instrumentation.AnrInstrumentation
import com.callstack.otel.instrumentation.AppStartInstrumentation
import com.callstack.otel.instrumentation.CrashInstrumentation
import com.callstack.otel.instrumentation.LifecycleInstrumentation
import com.callstack.otel.instrumentation.SessionInstrumentation
import io.opentelemetry.api.baggage.propagation.W3CBaggagePropagator
import io.opentelemetry.api.common.AttributeKey.stringKey
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.context.Context
import io.opentelemetry.context.propagation.ContextPropagators
import io.opentelemetry.contrib.filter.FilteringLogRecordProcessor
import io.opentelemetry.sdk.logs.LogLimits
import io.opentelemetry.sdk.logs.LogRecordProcessor
import io.opentelemetry.sdk.metrics.Aggregation
import io.opentelemetry.sdk.metrics.InstrumentSelector
import io.opentelemetry.sdk.metrics.InstrumentType
import io.opentelemetry.sdk.metrics.View
import io.opentelemetry.sdk.metrics.data.AggregationTemporality
import io.opentelemetry.sdk.trace.ReadWriteSpan
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.SpanLimits
import io.opentelemetry.sdk.trace.SpanProcessor
import io.opentelemetry.sdk.trace.data.LinkData
import io.opentelemetry.sdk.trace.samplers.Sampler
import io.opentelemetry.sdk.trace.samplers.SamplingResult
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
    if (testOption("native-settings") == "on") useNativeSettings()
    if (testOption("sampler") == "no-cold-start") sampler = samplerOf { _, attributes -> attributes.get(stringKey("start.type")) != "cold" }
    if (testOption("native-limits") == "on") useNativeLimits()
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

private fun samplerOf(isKept: (name: String, attributes: Attributes) -> Boolean) = object : Sampler {
  override fun shouldSample(c: Context, traceId: String, name: String, kind: SpanKind, attributes: Attributes, links: List<LinkData>) =
    if (isKept(name, attributes)) SamplingResult.recordAndSample() else SamplingResult.drop()

  override fun getDescription() = "TestSampler"
}

private fun RNOtelConfig.useNativeSettings() {
  sampler = samplerOf { name, _ -> name != "noise" }
  spanProcessors = listOf(object : SpanProcessor {
    override fun onStart(context: Context, span: ReadWriteSpan) {
      span.setAttribute("processed", true)
    }

    override fun isStartRequired() = true
    override fun onEnd(span: ReadableSpan) {}
    override fun isEndRequired() = false
  })
  logRecordProcessors = { sdkProcessor ->
    listOf(
      LogRecordProcessor { _, record ->
        if (record.getAttribute(stringKey("exception.message")) == "poison") TODO("poison")
        record.setAttribute(stringKey("processed"), "yes")
      },
      FilteringLogRecordProcessor(sdkProcessor) {
        it.bodyValue?.asString() != "noise" &&
          it.attributes.get(stringKey("exception.message")) != "noise" &&
          it.attributes.get(stringKey("exception.type")) != "SIGABRT"
      },
    )
  }
  views = listOf(
    InstrumentSelector.builder().setType(InstrumentType.HISTOGRAM).build() to
      View.builder().setAggregation(Aggregation.explicitBucketHistogram(listOf(5.0, 10.0))).build(),
    InstrumentSelector.builder().setName("kept.duration").build() to View.builder().setName("shop.duration").build(),
    InstrumentSelector.builder().setName("taps").build() to View.builder().setAttributeFilter(setOf("screen")).build(),
    InstrumentSelector.builder().setName("noise").build() to View.builder().setAggregation(Aggregation.drop()).build(),
  )
  propagators = ContextPropagators.create(W3CBaggagePropagator.getInstance())
}

private fun RNOtelConfig.useNativeLimits() {
  spanLimits = SpanLimits.builder().setMaxAttributeValueLength(40).setMaxNumberOfEvents(1).build()
  logRecordLimits = LogLimits.builder().setMaxAttributeValueLength(40).build()
}

private fun Application.testOption(name: String): String? =
  if (!BuildConfig.OTEL_TEST_MODE) null
  else File(getExternalFilesDir(null), "otel-$name").takeIf { it.exists() }?.readText()?.trim()
