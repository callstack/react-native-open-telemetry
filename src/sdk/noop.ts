import {createNoopMeter, ProxyTracerProvider, type MeterProvider} from '@opentelemetry/api';
import type {SdkHandle} from './config';

export const noopMeterProvider: MeterProvider = {getMeter: createNoopMeter};

export const noopHandle = (): SdkHandle => ({
  tracerProvider: new ProxyTracerProvider(),
  meterProvider: noopMeterProvider,
  forceFlush: async () => {},
  shutdown: async () => {},
});
