import {SeverityNumber, ValueType, type Attributes, type SpanContext} from '@opentelemetry/api';
import type {InstrumentationScope} from '@opentelemetry/core';
import type {ReadableLogRecord} from '@opentelemetry/sdk-logs';
import {AggregationTemporality, DataPointType, type Histogram, type ResourceMetrics} from '@opentelemetry/sdk-metrics';
import type {ReadableSpan} from '@opentelemetry/sdk-trace';
import type {AttrValue, SeamAttribute, SeamHistogram, SeamLog, SeamScope, SeamScopeMetrics, SeamSpan, SeamSpanContext} from '../native/Otel.nitro';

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
  ...(r.severityText ? {severityText: r.severityText} : {}),
  ...(r.body != null ? {body: JSON.parse(JSON.stringify({value: r.body}))} : {}),
  time: r.hrTime,
  observedTime: r.hrTimeObserved,
  attributes: attrs(r.attributes as Attributes),
  droppedAttributesCount: r.droppedAttributesCount,
  scope: scopeOf(r.instrumentationScope),
});

const METRIC_KINDS = {
  [DataPointType.SUM]: 'sum',
  [DataPointType.GAUGE]: 'gauge',
  [DataPointType.HISTOGRAM]: 'histogram',
} as const;

const toSeamHistogram = ({buckets, ...totals}: Histogram): SeamHistogram => ({...totals, ...buckets});

export const toSeamMetrics = ({scopeMetrics}: ResourceMetrics): SeamScopeMetrics[] =>
  scopeMetrics.map(({scope, metrics}) => ({
    scope: scopeOf(scope),
    metrics: metrics.flatMap(metric => {
      if (metric.dataPointType === DataPointType.EXPONENTIAL_HISTOGRAM) return [];
      const {name, description, unit, valueType} = metric.descriptor;
      return {
        name,
        description,
        unit,
        kind: METRIC_KINDS[metric.dataPointType],
        isLong: valueType === ValueType.INT,
        isMonotonic: metric.dataPointType === DataPointType.SUM && metric.isMonotonic,
        isDelta: metric.aggregationTemporality === AggregationTemporality.DELTA,
        points: metric.dataPoints.map(({startTime, endTime, attributes, value}) => ({
          start: startTime,
          end: endTime,
          attributes: attrs(attributes),
          value: typeof value === 'number' ? value : toSeamHistogram(value),
        })),
      };
    }),
  }));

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
    events: span.events.map(({name, time, attributes, droppedAttributesCount = 0}) => ({name, time, attributes: attrs(attributes), droppedAttributesCount})),
    links: span.links.map(({context, attributes, droppedAttributesCount = 0}) => ({context: ctxOf(context), attributes: attrs(attributes), droppedAttributesCount})),
    status: {code: span.status.code, ...(span.status.message ? {message: span.status.message} : {})},
    scope: scopeOf(span.instrumentationScope),
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
  };
}
