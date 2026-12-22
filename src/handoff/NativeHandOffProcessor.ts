import {diag, TraceFlags} from '@opentelemetry/api';
import type {LogRecordProcessor, ReadableLogRecord} from '@opentelemetry/sdk-logs';
import type {ReadableSpan, SpanProcessor} from '@opentelemetry/sdk-trace';
import type {Otel} from '../native/Otel.nitro';
import {toSeamLog, toSeamSpan} from './toSeamSpan';

export class NativeHandOffProcessor implements SpanProcessor, LogRecordProcessor {
  private reported = false;
  constructor(private readonly native: Otel) {}
  onStart(): void {}
  onEnd(span: ReadableSpan): void {
    if (!(span.spanContext().traceFlags & TraceFlags.SAMPLED)) return;
    this.attempt(() => this.native.handOff([toSeamSpan(span)]));
  }
  onEmit(record: ReadableLogRecord): void {
    this.attempt(() => this.native.handOffLogs([toSeamLog(record)]));
  }
  private attempt(handOff: () => void): void {
    try {
      handOff();
    } catch (e) {
      if (!this.reported) diag.error('handOff failed, dropping telemetry', e);
      this.reported = true;
    }
  }
  forceFlush(): Promise<void> {
    return this.native.flush(5000);
  }
  shutdown(): Promise<void> {
    return this.native.flush(5000);
  }
}
