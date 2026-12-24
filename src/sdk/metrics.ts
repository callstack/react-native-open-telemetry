import type {Meter} from '@opentelemetry/api';
import type {Resource} from '@opentelemetry/resources';
import {MeterProvider, PeriodicExportingMetricReader, type PushMetricExporter} from '@opentelemetry/sdk-metrics';

const RECORDERS = {createCounter: 'add', createUpDownCounter: 'add', createHistogram: 'record', createGauge: 'record'};

type Methods<T = unknown> = Record<string, (...args: unknown[]) => T>;

function recordWhile(isEnabled: () => boolean, meter: Meter): Meter {
  const gated = Object.create(meter);
  for (const [create, record] of Object.entries(RECORDERS))
    gated[create] = (...args: unknown[]) => {
      const instrument = (meter as unknown as Methods<Methods>)[create]!(...args);
      const write = instrument[record]!.bind(instrument);
      instrument[record] = (...values) => {
        if (isEnabled()) write(...values);
      };
      return instrument;
    };
  return gated;
}

export function createMeterProvider(exporter: PushMetricExporter, resource: Resource, testMode: boolean, isEnabled: () => boolean) {
  const reader = new PeriodicExportingMetricReader({exporter, exportIntervalMillis: testMode ? 120_000 : 60_000});
  const collect = reader.collect.bind(reader);
  reader.collect = async options => (isEnabled() ? collect(options) : {resourceMetrics: {resource, scopeMetrics: []}, errors: []});
  const provider = new MeterProvider({resource, readers: [reader]});
  const getMeter = provider.getMeter.bind(provider);
  provider.getMeter = (...args) => recordWhile(isEnabled, getMeter(...args));
  return provider;
}
