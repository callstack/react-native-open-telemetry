package com.callstack.otel.core

import io.opentelemetry.api.baggage.propagation.W3CBaggagePropagator
import io.opentelemetry.api.trace.propagation.W3CTraceContextPropagator
import io.opentelemetry.context.propagation.ContextPropagators
import io.opentelemetry.context.propagation.TextMapPropagator
import io.opentelemetry.instrumentation.okhttp.v3_0.OkHttpTelemetry
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.trace.SdkTracerProvider
import okhttp3.Call
import okhttp3.OkHttpClient

private fun wildcardToRegex(pattern: String) = Regex(pattern.split("*").joinToString(".*", transform = Regex::escape))

private fun telemetry(tracerProvider: SdkTracerProvider, propagators: ContextPropagators) = OkHttpTelemetry.create(
  OpenTelemetrySdk.builder().setTracerProvider(tracerProvider).setPropagators(propagators).build(),
)

class NetworkTracing(tracerProvider: SdkTracerProvider, ignoreUrls: List<String>, propagateUrls: List<String>) {
  private val ignored = ignoreUrls.map(::wildcardToRegex)
  private val propagated = propagateUrls.map(::wildcardToRegex)
  private val spanOnly = telemetry(tracerProvider, ContextPropagators.noop())
  private val spanAndHeader = telemetry(
    tracerProvider,
    ContextPropagators.create(TextMapPropagator.composite(W3CTraceContextPropagator.getInstance(), W3CBaggagePropagator.getInstance())),
  )

  fun callFactoryFor(url: String, client: OkHttpClient): Call.Factory = when {
    ignored.any(url::matches) -> client
    propagated.any(url::matches) -> spanAndHeader.createCallFactory(client)
    else -> spanOnly.createCallFactory(client)
  }
}
