import {SeverityNumber, type Attributes, type SpanContext} from '@opentelemetry/api';
import type {InstrumentationScope} from '@opentelemetry/core';
import type {ReadableLogRecord} from '@opentelemetry/sdk-logs';
import type {ReadableSpan} from '@opentelemetry/sdk-trace';
import type {AttrValue, SeamAttribute, SeamLog, SeamScope, SeamSpan, SeamSpanContext} from '../native/Otel.nitro';

const PRIMS = ['string', 'number', 'boolean'];
const seamValue = (v: unknown): v is AttrValue =>
  PRIMS.includes(typeof v) ||
  (Array.isArray(v) && v.every(x => PRIMS.includes(typeof x) && typeof x === typeof v[0]));

export const attrs = (a: Attributes | undefined): SeamAttribute[] => {
  const out: SeamAttribute[] = [];
  for (const key in a) {
    const value: unknown = a[key];
    if (seamValue(value)) out.push({key, value});
  }
  return out;
};

const ctxOf = (c: SpanContext): SeamSpanContext => {
  const traceState = c.traceState?.serialize();
  return {traceId: c.traceId, spanId: c.spanId, traceFlags: c.traceFlags, ...(traceState ? {traceState} : {})};
};

const scopeOf = (scope: InstrumentationScope & {attributes?: Attributes}): SeamScope => ({
  name: scope.name,
  ...(scope.version ? {version: scope.version} : {}),
  ...(scope.schemaUrl ? {schemaUrl: scope.schemaUrl} : {}),
  attributes: attrs(scope.attributes),
});

export const toSeamLog = (r: ReadableLogRecord): SeamLog => ({
  ...(r.spanContext ? {context: ctxOf(r.spanContext)} : {}),
  ...(r.eventName ? {eventName: r.eventName} : {}),
  severity: r.severityNumber ?? SeverityNumber.UNSPECIFIED,
  time: r.hrTime,
  observedTime: r.hrTimeObserved,
  attributes: attrs(r.attributes as Attributes),
  scope: scopeOf(r.instrumentationScope),
});

export function toSeamSpan(span: ReadableSpan): SeamSpan {
  const parent = span.parentSpanContext?.spanId;
  return {
    context: ctxOf(span.spanContext()),
    ...(parent ? {parentSpanId: parent} : {}),
    name: span.name,
    kind: span.kind,
    start: span.startTime,
    end: span.endTime,
    attributes: attrs(span.attributes),
    events: span.events.map(e => ({name: e.name, time: e.time, attributes: attrs(e.attributes)})),
    links: span.links.map(l => ({context: ctxOf(l.context), attributes: attrs(l.attributes)})),
    status: {code: span.status.code, ...(span.status.message ? {message: span.status.message} : {})},
    scope: scopeOf(span.instrumentationScope),
  };
}
