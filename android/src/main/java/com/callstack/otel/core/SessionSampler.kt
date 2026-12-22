package com.callstack.otel.core

import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.context.Context
import io.opentelemetry.sdk.trace.data.LinkData
import io.opentelemetry.sdk.trace.samplers.Sampler

class SessionSampler(private val sessions: SessionManager, private val traces: Sampler) : Sampler {
  override fun shouldSample(
    parentContext: Context,
    traceId: String,
    name: String,
    spanKind: SpanKind,
    attributes: Attributes,
    parentLinks: List<LinkData>,
  ) = (if (sessions.current().sampled) traces else Sampler.alwaysOff())
    .shouldSample(parentContext, traceId, name, spanKind, attributes, parentLinks)

  override fun getDescription() = "SessionSampler{${traces.description}}"
}
