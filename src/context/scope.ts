import type {Attributes, Tracer} from '@opentelemetry/api';

export const DEGRADED_ATTR = 'com.callstack.context.degraded';

const attributes: Attributes = {};

export function markDegraded(): void {
  attributes[DEGRADED_ATTR] = true;
}

export function stampScope(tracer: Tracer): Tracer {
  (tracer as Tracer & {instrumentationScope: {attributes?: Attributes}}).instrumentationScope.attributes = attributes;
  return tracer;
}
