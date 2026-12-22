import type {Attributes} from '@opentelemetry/api';
import type {LogRecordProcessor} from '@opentelemetry/sdk-logs';
import type {SpanProcessor} from '@opentelemetry/sdk-trace';

export function stampProcessor(attributes: () => Attributes): SpanProcessor & LogRecordProcessor {
  const stamp = (target: {setAttributes(attributes: Attributes): unknown}): void => {
    target.setAttributes(attributes());
  };
  return {
    onStart: stamp,
    onEmit: stamp,
    onEnd: () => {},
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
}
