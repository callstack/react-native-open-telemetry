package com.callstack.otel.core

import android.util.Log
import io.opentelemetry.api.trace.Span
import io.opentelemetry.context.Context
import io.opentelemetry.context.ContextKey
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.LogLimits
import io.opentelemetry.sdk.logs.LogRecordProcessor
import io.opentelemetry.sdk.logs.ReadWriteLogRecord
import io.opentelemetry.sdk.logs.SdkLoggerProvider
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.BatchLogRecordProcessor
import io.opentelemetry.sdk.resources.Resource
import java.util.concurrent.TimeUnit

private class Delivery {
  var result: CompletableResultCode = CompletableResultCode.ofSuccess()
}

private val DELIVERY = ContextKey.named<Delivery>("rnotel-log-delivery")

internal class ImmediateLogRecordProcessor(
  private val batch: BatchLogRecordProcessor,
  private val limits: LogLimits,
  appProcessors: (LogRecordProcessor) -> List<LogRecordProcessor>,
) : LogRecordProcessor {
  val processors = appProcessors(this)

  override fun onEmit(context: Context, record: ReadWriteLogRecord) {
    val delivery = context.get(DELIVERY) ?: return batch.onEmit(context, record)
    delivery.result = batch.logRecordExporter.export(listOf(record.toLogRecordData()))
  }

  override fun forceFlush(): CompletableResultCode = batch.forceFlush()
  override fun shutdown(): CompletableResultCode = batch.shutdown()

  fun exportNow(log: LogRecordData, resource: Resource = log.resource): CompletableResultCode {
    val delivery = Delivery()
    val scope = log.instrumentationScopeInfo
    try {
      SdkLoggerProvider.builder().setResource(resource).setLogLimits { limits }.apply { processors.forEach(::addLogRecordProcessor) }.build()
        .loggerBuilder(scope.name).apply { scope.version?.let(::setInstrumentationVersion) }.build()
        .logRecordBuilder()
        .setContext(Context.root().with(Span.wrap(log.spanContext)).with(DELIVERY, delivery))
        .setTimestamp(log.timestampEpochNanos, TimeUnit.NANOSECONDS)
        .setObservedTimestamp(log.observedTimestampEpochNanos, TimeUnit.NANOSECONDS)
        .setSeverity(log.severity)
        .setAllAttributes(log.attributes)
        .apply {
          log.severityText?.let(::setSeverityText)
          log.bodyValue?.let(::setBody)
          log.eventName?.let(::setEventName)
        }
        .emit()
    } catch (e: Throwable) {
      Log.w("RNOtel", "a log record processor failed; the log record is lost", e)
    }
    return delivery.result
  }
}
