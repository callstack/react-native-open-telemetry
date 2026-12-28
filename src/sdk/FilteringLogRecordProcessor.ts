import type {Context} from '@opentelemetry/api';
import type {LogRecordProcessor, ReadableLogRecord, ReadWriteLogRecord} from '@opentelemetry/sdk-logs';

export class FilteringLogRecordProcessor implements LogRecordProcessor {
  constructor(
    private readonly delegate: LogRecordProcessor,
    private readonly predicate: (record: ReadableLogRecord) => boolean,
  ) {}
  onEmit(record: ReadWriteLogRecord, context?: Context): void {
    if (this.predicate(record)) this.delegate.onEmit(record, context);
  }
  forceFlush(): Promise<void> {
    return this.delegate.forceFlush();
  }
  shutdown(): Promise<void> {
    return this.delegate.shutdown();
  }
}
