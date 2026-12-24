import type {Resource} from '@opentelemetry/resources';
import {MeterProvider, PeriodicExportingMetricReader, type PushMetricExporter} from '@opentelemetry/sdk-metrics';

export const createMeterProvider = (exporter: PushMetricExporter, resource: Resource, testMode: boolean) =>
  new MeterProvider({
    resource,
    readers: [new PeriodicExportingMetricReader({exporter, exportIntervalMillis: testMode ? 120_000 : 60_000})],
  });
