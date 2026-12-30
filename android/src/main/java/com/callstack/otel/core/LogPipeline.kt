package com.callstack.otel.core

import io.opentelemetry.context.Context
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.LogLimits
import io.opentelemetry.sdk.logs.LogRecordProcessor
import io.opentelemetry.sdk.logs.ReadWriteLogRecord
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.LogRecordExporter
import io.opentelemetry.sdk.resources.Resource

internal class LogPipeline(
  val batch: LogRecordProcessor,
  exporter: LogRecordExporter,
  private val limits: LogLimits,
  appProcessors: (LogRecordProcessor) -> List<LogRecordProcessor>,
) : LogRecordProcessor {
  private val sdkProcessor = ImmediateExport(batch, exporter)
  private val processors = LogRecordProcessor.composite(appProcessors(sdkProcessor))

  override fun onEmit(context: Context, record: ReadWriteLogRecord) = processors.onEmit(context, record)

  override fun forceFlush(): CompletableResultCode = CompletableResultCode.ofAll(listOf(processors.forceFlush(), batch.forceFlush()))
  override fun shutdown(): CompletableResultCode = CompletableResultCode.ofAll(listOf(processors.shutdown(), batch.shutdown()))

  fun exportNow(log: LogRecordData, resource: Resource = log.resource) = sdkProcessor.export(log, resource, limits, processors)
}
