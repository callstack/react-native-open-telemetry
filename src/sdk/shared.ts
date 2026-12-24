import {metrics, trace, type Context} from '@opentelemetry/api';
import type {Instrumentation} from '@opentelemetry/browser-api';
import type {LoggerProvider} from '@opentelemetry/sdk-logs';
import type {MeterProvider} from '@opentelemetry/sdk-metrics';
import type {TracerProvider} from '@opentelemetry/sdk-trace';
import {MARKER, type PatchMarker} from '../context/patch';
import {probeAsyncContext} from '../context/probe';
import {stampScope} from '../context/scope';
import type {SdkConfig, SdkHandle} from './config';
import {instrumentNetwork, type NetworkConfig} from './network';
import {noopHandle, noopMeterProvider} from './noop';

export const TAG = '[react-native-open-telemetry]';

export type AppStart = {startTime: number; context: Context};

const MAX_START_MS = 60_000;

export const recentStart = (start: AppStart): AppStart | undefined =>
  Date.now() - start.startTime > MAX_START_MS ? undefined : start;

export function register(
  provider: TracerProvider,
  network: NetworkConfig,
  isEnabled: () => boolean,
  setEnabled: (enabled: boolean) => void,
  instrumentations: Instrumentation[] = [],
  loggerProvider?: LoggerProvider,
  meterProvider?: MeterProvider,
): SdkHandle {
  const getTracer = provider.getTracer.bind(provider);
  provider.getTracer = (name, version, options) => stampScope(getTracer(name, version, options));
  if (!trace.setGlobalTracerProvider(provider)) {
    console.error(`${TAG} another tracer provider is already registered; trace.getTracer() will not reach this SDK.`);
  }
  if (meterProvider && !metrics.setGlobalMeterProvider(meterProvider)) {
    console.error(`${TAG} another meter provider is already registered; metrics.getMeter() will not reach this SDK.`);
  }
  instrumentNetwork(provider, network, isEnabled);
  const forEachInstrumentation = (action: 'enable' | 'disable', call: (instrumentation: Instrumentation) => void) => {
    for (const instrumentation of instrumentations)
      try {
        call(instrumentation);
      } catch (e) {
        console.error(`${TAG} failed to ${action} instrumentation ${instrumentation.instrumentationName}.`, e);
      }
  };
  forEachInstrumentation('enable', i => i.enable({tracerProvider: provider, loggerProvider}));
  probeAsyncContext().catch(() => {});
  return {
    tracerProvider: provider,
    meterProvider: meterProvider ?? noopMeterProvider,
    enable: () => setEnabled(true),
    disable: () => setEnabled(false),
    forceFlush: async () => void (await Promise.all([provider.forceFlush(), meterProvider?.forceFlush()])),
    shutdown: async () => {
      forEachInstrumentation('disable', i => i.disable());
      await Promise.all([provider.shutdown(), meterProvider?.shutdown()]);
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
