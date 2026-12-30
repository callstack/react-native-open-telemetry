package com.callstack.otel.core

import io.opentelemetry.api.common.Attributes
import io.opentelemetry.context.propagation.ContextPropagators
import io.opentelemetry.sdk.logs.LogLimits
import io.opentelemetry.sdk.logs.LogRecordProcessor
import io.opentelemetry.sdk.metrics.InstrumentSelector
import io.opentelemetry.sdk.metrics.View
import io.opentelemetry.sdk.trace.SpanLimits
import io.opentelemetry.sdk.trace.SpanProcessor
import io.opentelemetry.sdk.trace.samplers.Sampler
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

val EVERY_URL = listOf("*")

class SignalExport(val url: String, val headers: Map<String, String>, timeout: Duration?, compression: String?) {
  val timeout = timeout ?: 10.seconds
  val compression = compression ?: "gzip"
}

data class CoreConfig(
  val serviceName: String,
  val serviceVersion: String? = null,
  val resourceAttributes: Attributes = Attributes.empty(),
  val traces: SignalExport? = null,
  val logs: SignalExport? = null,
  val metrics: SignalExport? = null,
  val deltaMetrics: Boolean = false,
  val backgroundInactivityTimeout: Duration? = null,
  val maxLifetime: Duration? = null,
  val sampleRatio: Double = 1.0,
  val traceRatio: Double = 1.0,
  val ignoreUrls: List<String> = emptyList(),
  val propagateTraceHeaderCorsUrls: List<String> = EVERY_URL,
  val diskBuffering: Boolean = true,
  val sampler: Sampler = Sampler.alwaysOn(),
  val spanProcessors: List<SpanProcessor> = emptyList(),
  val logRecordProcessors: (LogRecordProcessor) -> List<LogRecordProcessor> = ::listOf,
  val views: List<Pair<InstrumentSelector, View>> = emptyList(),
  val spanLimits: SpanLimits = SpanLimits.getDefault(),
  val logRecordLimits: LogLimits = LogLimits.getDefault(),
  val propagators: ContextPropagators? = null,
)

data class InitResult(
  val alreadyInitialized: Boolean,
  val testMode: Boolean,
  val error: String? = null,
  val traceRatio: Double = 1.0,
  val ignoreUrls: List<String> = emptyList(),
  val propagateTraceHeaderCorsUrls: List<String> = EVERY_URL,
  val logs: Boolean = false,
  val metrics: Boolean = false,
  val deltaMetrics: Boolean = false,
)

fun validateTraceRatio(ratio: Double): String? =
  if (ratio in 0.0..1.0) null else "invalid traceRatio $ratio: expected 0 to 1"
