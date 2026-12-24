package com.callstack.otel.core

import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.context.Context
import io.opentelemetry.sdk.trace.data.LinkData
import io.opentelemetry.sdk.trace.samplers.Sampler

class SessionSampler(private val sessions: SessionManager, traces: Sampler) : Sampler {
  private val kept = Sampler.parentBased(traces)
  private val dropped = Sampler.parentBased(Sampler.alwaysOff())

  override fun shouldSample(
    parentContext: Context,
    traceId: String,
    name: String,
    spanKind: SpanKind,
    attributes: Attributes,
    parentLinks: List<LinkData>,
  ) = when (sessions.current()?.sampled) {
    true -> kept
    false -> dropped
    null -> Sampler.alwaysOff()
  }.shouldSample(parentContext, traceId, name, spanKind, attributes, parentLinks)

  override fun getDescription() = "SessionSampler{${kept.description}}"
}
