package com.callstack.otel.core

import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.context.Context
import io.opentelemetry.sdk.trace.data.LinkData
import io.opentelemetry.sdk.trace.samplers.Sampler
import io.opentelemetry.sdk.trace.samplers.SamplingDecision
import io.opentelemetry.sdk.trace.samplers.SamplingResult

class SessionSampler(private val sessions: SessionManager, private val traces: Sampler, private val sampler: Sampler) : Sampler {
  override fun shouldSample(
    parentContext: Context,
    traceId: String,
    name: String,
    spanKind: SpanKind,
    attributes: Attributes,
    parentLinks: List<LinkData>,
  ): SamplingResult {
    val kept = sessions.current().sampled &&
      traces.shouldSample(parentContext, traceId, name, spanKind, attributes, parentLinks).decision == SamplingDecision.RECORD_AND_SAMPLE
    return if (kept) sampler.shouldSample(parentContext, traceId, name, spanKind, attributes, parentLinks) else SamplingResult.drop()
  }

  override fun getDescription() = "SessionSampler{${traces.description},${sampler.description}}"
}
