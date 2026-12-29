package com.callstack.otel.core

import com.margelo.nitro.callstack.otel.SeamLog
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.logs.Severity
import io.opentelemetry.api.trace.SpanContext
import io.opentelemetry.sdk.logs.ReadWriteLogRecord
import io.opentelemetry.sdk.logs.data.Body
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.resources.Resource

internal class JsLogRecord(private val log: SeamLog, private val resource: Resource) : ReadWriteLogRecord, LogRecordData {
  private val body = log.body?.let { bodyOf(it.getAny("value")) }
  private val attrs by lazy { attributesOf(log.attributes) }
  private val context by lazy { log.context?.let(::contextOf) ?: SpanContext.getInvalid() }
  private val scope by lazy { scopeInfoOf(log.scope) }

  override fun getResource() = resource
  override fun getInstrumentationScopeInfo() = scope
  override fun getTimestampEpochNanos() = epochNanos(log.time)
  override fun getObservedTimestampEpochNanos() = epochNanos(log.observedTime)
  override fun getSpanContext() = context
  override fun getSeverity() =
    Severity.entries.firstOrNull { it.severityNumber == log.severity.toInt() } ?: Severity.UNDEFINED_SEVERITY_NUMBER
  override fun getSeverityText() = log.severityText
  override fun getEventName() = log.eventName
  override fun getBodyValue() = body
  @Deprecated("otel-java deprecated API; still abstract")
  override fun getBody(): Body = @Suppress("DEPRECATION") (body?.let { Body.string(it.asString()) } ?: Body.empty())
  override fun getAttributes() = attrs
  override fun getTotalAttributeCount() = log.attributes.size + log.droppedAttributesCount.toInt()

  override fun <T : Any> setAttribute(key: AttributeKey<T>, value: T?) = this
  override fun toLogRecordData() = this
}
