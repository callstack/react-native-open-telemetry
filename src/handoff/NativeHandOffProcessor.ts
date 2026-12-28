import {diag, TraceFlags} from '@opentelemetry/api';
import {ExportResultCode, type ExportResult} from '@opentelemetry/core';
import type {LogRecordProcessor, ReadableLogRecord} from '@opentelemetry/sdk-logs';
import type {PushMetricExporter, ResourceMetrics} from '@opentelemetry/sdk-metrics';
import type {ReadableSpan, SpanProcessor} from '@opentelemetry/sdk-trace';
import type {Otel} from '../native/Otel.nitro';
import {toSeamLog, toSeamMetrics, toSeamSpan} from './toSeamSpan';

export class NativeHandOffProcessor implements SpanProcessor, LogRecordProcessor, PushMetricExporter {
  private reported = false;
  private isShutdown = false;
  constructor(private readonly native: Otel) {}
  onStart(): void {}
  onEnd(span: ReadableSpan): void {
    if (this.isShutdown || !(span.spanContext().traceFlags & TraceFlags.SAMPLED)) return;
    this.attempt(() => this.native.handOff([toSeamSpan(span)]));
  }
  onEmit(record: ReadableLogRecord): void {
    this.attempt(() => this.native.handOffLogs([toSeamLog(record)]));
  }
  export(metrics: ResourceMetrics, onResult: (result: ExportResult) => void): void {
    this.attempt(() => this.native.handOffMetrics(toSeamMetrics(metrics)));
    onResult({code: ExportResultCode.SUCCESS});
  }
  private attempt(handOff: () => void): void {
    try {
      handOff();
    } catch (e) {
      if (!this.reported) diag.error('handOff failed, dropping telemetry', e);
      this.reported = true;
    }
  }
  async forceFlush(): Promise<void> {
    if (!this.isShutdown) await this.native.flush(5000);
  }
  async shutdown(): Promise<void> {
    this.isShutdown = true;
  }
}
