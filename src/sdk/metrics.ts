import type {Resource} from '@opentelemetry/resources';
import {MeterProvider, PeriodicExportingMetricReader, type PushMetricExporter, type ViewOptions} from '@opentelemetry/sdk-metrics';

export const createMeterProvider = (exporter: PushMetricExporter, resource: Resource, testMode: boolean, views?: ViewOptions[]) =>
  new MeterProvider({
    resource,
    ...(views ? {views} : {}),
    readers: [new PeriodicExportingMetricReader({exporter, exportIntervalMillis: testMode ? 120_000 : 60_000})],
  });
