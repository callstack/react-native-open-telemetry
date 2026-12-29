package com.callstack.otel.core

import com.margelo.nitro.callstack.otel.SeamScope
import com.margelo.nitro.callstack.otel.SeamSpan
import com.margelo.nitro.callstack.otel.SeamSpanContext
import io.opentelemetry.api.trace.SpanContext
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.api.trace.StatusCode
import io.opentelemetry.api.trace.TraceFlags
import io.opentelemetry.api.trace.TraceState
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.sdk.common.InstrumentationLibraryInfo
import io.opentelemetry.sdk.common.InstrumentationScopeInfo
import io.opentelemetry.sdk.resources.Resource
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.data.EventData
import io.opentelemetry.sdk.trace.data.LinkData
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.data.StatusData
import java.util.concurrent.ConcurrentHashMap

private fun traceState(s: String?): TraceState {
  if (s.isNullOrEmpty()) return TraceState.getDefault()
  val b = TraceState.builder()
  for (kv in s.split(',').asReversed()) {
    val i = kv.indexOf('=')
    if (i > 0) b.put(kv.substring(0, i).trim(), kv.substring(i + 1).trim())
  }
  return b.build()
}

internal fun contextOf(c: SeamSpanContext): SpanContext =
  SpanContext.create(c.traceId, c.spanId, TraceFlags.fromByte(c.traceFlags.toInt().toByte()), traceState(c.traceState))

private val sharedScopes = ConcurrentHashMap<InstrumentationScopeInfo, InstrumentationScopeInfo>()

internal fun scopeInfoOf(scope: SeamScope): InstrumentationScopeInfo =
  InstrumentationScopeInfo.builder(scope.name)
    .apply { scope.version?.let(::setVersion); scope.schemaUrl?.let(::setSchemaUrl) }
    .setAttributes(attributesOf(scope.attributes))
    .build()
    .let { sharedScopes.putIfAbsent(it, it) ?: it }

class JsSpanData(private val span: SeamSpan, private val resource: Resource) : ReadableSpan, SpanData {
  private val context by lazy { contextOf(span.context) }
  private val parent by lazy {
    span.parentSpanId?.let { SpanContext.create(span.context.traceId, it, context.traceFlags, context.traceState) }
      ?: SpanContext.getInvalid()
  }
  private val spanKind by lazy { SpanKind.values().getOrElse(span.kind.toInt()) { SpanKind.INTERNAL } }
  private val attrs by lazy { attributesOf(span.attributes) }
  private val eventList by lazy { span.events.map { EventData.create(epochNanos(it.time), it.name, attributesOf(it.attributes), it.attributes.size + it.droppedAttributesCount.toInt()) } }
  private val linkList by lazy { span.links.map { LinkData.create(contextOf(it.context), attributesOf(it.attributes), it.attributes.size + it.droppedAttributesCount.toInt()) } }
  private val statusData by lazy {
    StatusData.create(StatusCode.values().getOrElse(span.status.code.toInt()) { StatusCode.UNSET }, span.status.message.orEmpty())
  }
  private val scope by lazy { scopeInfoOf(span.scope) }

  override fun getName() = span.name
  override fun getKind() = spanKind
  override fun getSpanContext() = context
  override fun getParentSpanContext() = parent
  override fun getStatus() = statusData
  override fun getStartEpochNanos() = epochNanos(span.start)
  override fun getEndEpochNanos() = epochNanos(span.end)
  override fun getAttributes() = attrs
  override fun getEvents() = eventList
  override fun getLinks() = linkList
  override fun hasEnded() = true
  override fun getTotalRecordedEvents() = span.events.size + span.droppedEventsCount.toInt()
  override fun getTotalRecordedLinks() = span.links.size + span.droppedLinksCount.toInt()
  override fun getTotalAttributeCount() = span.attributes.size + span.droppedAttributesCount.toInt()
  override fun getInstrumentationScopeInfo() = scope
  @Deprecated("otel-java deprecated API; still abstract on both interfaces")
  override fun getInstrumentationLibraryInfo(): InstrumentationLibraryInfo =
    @Suppress("DEPRECATION") InstrumentationLibraryInfo.create(scope.name, scope.version, scope.schemaUrl)
  override fun getResource() = resource

  override fun toSpanData(): SpanData = this
  override fun getLatencyNanos() = endEpochNanos - startEpochNanos
  override fun <T : Any?> getAttribute(key: AttributeKey<T>): T? = attrs.get(key)
}
