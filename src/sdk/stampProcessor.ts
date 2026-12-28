import type {Attributes} from '@opentelemetry/api';
import type {LogRecordProcessor} from '@opentelemetry/sdk-logs';
import type {SpanProcessor} from '@opentelemetry/sdk-trace';

export function stampProcessor(attributes: () => Attributes): SpanProcessor & LogRecordProcessor {
  return {
    onStart: span => void span.setAttributes(attributes()),
    onEmit: record => void record.setAttributes({...attributes(), ...record.attributes}),
    onEnd: () => {},
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
}
