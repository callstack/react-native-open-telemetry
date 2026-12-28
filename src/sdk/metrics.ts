import type {Resource} from '@opentelemetry/resources';
import {MeterProvider, PeriodicExportingMetricReader, type PushMetricExporter, type ViewOptions} from '@opentelemetry/sdk-metrics';
import {TAG} from '../internal/tag';

export function createMeterProvider(exporter: PushMetricExporter, resource: Resource, testMode: boolean, views?: ViewOptions[]): MeterProvider | undefined {
  try {
    return new MeterProvider({
      resource,
      views,
      readers: [new PeriodicExportingMetricReader({exporter, exportIntervalMillis: testMode ? 120_000 : 60_000})],
    });
  } catch (e) {
    console.error(`${TAG} invalid views; JS metrics are off.`, e);
    return undefined;
  }
}
