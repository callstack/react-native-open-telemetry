import {createNoopMeter, ProxyTracerProvider, type MeterProvider} from '@opentelemetry/api';
import type {SdkHandle} from './config';

export const noopMeterProvider: MeterProvider = {getMeter: createNoopMeter};

export const noopHandle = (setEnabled: (enabled: boolean) => void = () => {}): SdkHandle => ({
  tracerProvider: new ProxyTracerProvider(),
  meterProvider: noopMeterProvider,
  enable: () => setEnabled(true),
  disable: () => setEnabled(false),
  forceFlush: async () => {},
  shutdown: async () => {},
});
