import {ROOT_CONTEXT, trace} from '@opentelemetry/api';
import type {Otel} from '../native/Otel.nitro';
import {recordAppReady} from './appReady';
import {recentStart, type AppStart} from './shared';

let native: Otel | undefined;

export function attachAppStart(otel: Otel): void {
  native = otel;
}

export function getAppStart(): AppStart | undefined {
  const start = native?.getAppStart();
  if (!start) return undefined;
  const {startTime, spanContext} = start;
  const parent = spanContext && {traceId: spanContext.traceId, spanId: spanContext.spanId, traceFlags: spanContext.traceFlags};
  return recentStart({startTime, context: parent ? trace.setSpanContext(ROOT_CONTEXT, parent) : ROOT_CONTEXT});
}

export function markAppReady(): void {
  const start = getAppStart();
  if (start && native?.claimAppReady()) recordAppReady(start);
}
