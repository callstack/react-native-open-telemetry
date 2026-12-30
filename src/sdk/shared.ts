import {logs, metrics, propagation, trace, type Context} from '@opentelemetry/api';
import type {Instrumentation} from '@opentelemetry/browser-api';
import {CompositePropagator, W3CBaggagePropagator, W3CTraceContextPropagator} from '@opentelemetry/core';
import type {LoggerProvider} from '@opentelemetry/sdk-logs';
import type {MeterProvider} from '@opentelemetry/sdk-metrics';
import type {TracerProvider} from '@opentelemetry/sdk-trace';
import {MARKER, type PatchMarker} from '../context/patch';
import {probeAsyncContext} from '../context/probe';
import {stampScope} from '../context/scope';
import type {SdkConfig, SdkHandle} from './config';
import type {SdkInstrumentationDeps} from './instrumentations';
import {noopHandle, noopLoggerProvider, noopMeterProvider} from './noop';

import {TAG} from '../internal/tag';

export {TAG};

export type AppStart = {startTime: number; context: Context};

const MAX_START_MS = 60_000;

export const recentStart = (start: AppStart): AppStart | undefined =>
  Date.now() - start.startTime > MAX_START_MS ? undefined : start;

export function register(
  provider: TracerProvider,
  {propagators, ignoreUrls, propagateTraceHeaderCorsUrls}: Pick<SdkConfig, 'propagators' | 'ignoreUrls' | 'propagateTraceHeaderCorsUrls'>,
  instrumentations: Instrumentation[] = [],
  loggerProvider?: LoggerProvider,
  meterProvider?: MeterProvider,
  afterMetrics?: () => void | Promise<void>,
): SdkHandle {
  const getTracer = provider.getTracer.bind(provider);
  provider.getTracer = (name, version, options) => stampScope(getTracer(name, version, options));
  if (!trace.setGlobalTracerProvider(provider)) {
    console.error(`${TAG} another tracer provider is already registered; trace.getTracer() will not reach this SDK.`);
  }
  if (meterProvider && !metrics.setGlobalMeterProvider(meterProvider)) {
    console.error(`${TAG} another meter provider is already registered; metrics.getMeter() will not reach this SDK.`);
  }
  if (loggerProvider && !logs.setGlobalLoggerProvider(loggerProvider)) {
    console.error(`${TAG} another logger provider is already registered; logs.getLogger() will not reach this SDK.`);
  }
  const propagator = new CompositePropagator({propagators: propagators ?? [new W3CTraceContextPropagator(), new W3CBaggagePropagator()]});
  if (!propagation.setGlobalPropagator(propagator)) {
    console.error(`${TAG} another propagator is already registered; requests send its headers.`);
  }
  const forEachInstrumentation = (action: 'enable' | 'disable', call: (instrumentation: Instrumentation) => void) => {
    for (const instrumentation of instrumentations)
      try {
        call(instrumentation);
      } catch (e) {
        console.error(`${TAG} failed to ${action} instrumentation ${instrumentation.instrumentationName}.`, e);
      }
  };
  const deps: SdkInstrumentationDeps = {tracerProvider: provider, loggerProvider, ignoreUrls, propagateTraceHeaderCorsUrls};
  forEachInstrumentation('enable', i => i.enable(deps));
  probeAsyncContext().catch(() => {});
  return {
    tracerProvider: provider,
    meterProvider: meterProvider ?? noopMeterProvider,
    loggerProvider: loggerProvider ?? noopLoggerProvider,
    forceFlush: async () => void (await Promise.all([provider.forceFlush(), loggerProvider?.forceFlush(), meterProvider?.forceFlush()])),
    shutdown: async () => {
      forEachInstrumentation('disable', i => i.disable());
      await Promise.allSettled([provider.shutdown(), loggerProvider?.shutdown(), Promise.resolve(meterProvider?.shutdown()).finally(afterMetrics)]);
    },
  };
}

type Marker = PatchMarker & {handle?: SdkHandle; warned?: boolean};

export function startOnce(start: (config?: SdkConfig) => SdkHandle, config?: SdkConfig): SdkHandle {
  const m: Marker = (globalThis as any)[MARKER];
  if (m.handle) {
    if (!m.warned) console.warn(`${TAG} startReactNativeSdk was already called; returning the first handle.`);
    m.warned = true;
    return m.handle;
  }
  try {
    m.handle = start(config);
  } catch (e) {
    console.error(`${TAG} start failed; telemetry is off.`, e);
    m.handle = noopHandle();
  }
  return m.handle;
}
