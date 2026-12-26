import type {Resource} from '@opentelemetry/resources';
import {MeterProvider, PeriodicExportingMetricReader, type PushMetricExporter} from '@opentelemetry/sdk-metrics';

export function createMeterProvider(exporter: PushMetricExporter, resource: Resource, testMode: boolean, isEnabled: () => boolean) {
  const reader = new PeriodicExportingMetricReader({exporter, exportIntervalMillis: testMode ? 120_000 : 60_000});
  const collect = reader.collect.bind(reader);
  reader.collect = async options => (isEnabled() ? collect(options) : {resourceMetrics: {resource, scopeMetrics: []}, errors: []});
  return new MeterProvider({resource, readers: [reader]});
}