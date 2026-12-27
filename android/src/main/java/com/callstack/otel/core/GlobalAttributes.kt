package com.callstack.otel.core

import io.opentelemetry.api.common.Attributes
import io.opentelemetry.context.Context
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.LogRecordProcessor
import io.opentelemetry.sdk.logs.ReadWriteLogRecord
import io.opentelemetry.sdk.trace.ReadWriteSpan
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.SpanProcessor

object GlobalAttributes : SpanProcessor, LogRecordProcessor {
  @Volatile var current: Attributes = Attributes.empty()
    private set

  @Synchronized fun update(set: Attributes, remove: Collection<String>): Attributes {
    val replaced = (remove + set.asMap().keys.map { it.key }).toSet()
    current = current.toBuilder().removeIf { it.key in replaced }.putAll(set).build()
    return current
  }

  override fun onStart(parentContext: Context, span: ReadWriteSpan) {
    span.setAllAttributes(current)
  }

  override fun onEmit(context: Context, record: ReadWriteLogRecord) {
    record.setAllAttributes(current)
  }

  override fun isStartRequired() = true

  override fun onEnd(span: ReadableSpan) {}

  override fun isEndRequired() = false

  override fun forceFlush() = CompletableResultCode.ofSuccess()

  override fun shutdown() = CompletableResultCode.ofSuccess()

  override fun close() {}
}
