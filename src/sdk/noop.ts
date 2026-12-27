import {createNoopLogger, createNoopMeter, ProxyTracerProvider, type LoggerProvider, type MeterProvider} from '@opentelemetry/api';
import type {SdkHandle} from './config';

export const noopMeterProvider: MeterProvider = {getMeter: createNoopMeter};
export const noopLoggerProvider: LoggerProvider = {getLogger: createNoopLogger};

export const noopHandle = (): SdkHandle => ({
  tracerProvider: new ProxyTracerProvider(),
  meterProvider: noopMeterProvider,
  loggerProvider: noopLoggerProvider,
  forceFlush: async () => {},
  shutdown: async () => {},
});
