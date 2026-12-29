import {emptyResource} from '@opentelemetry/resources';
import {AppState} from 'react-native';
import {LoggerProvider} from '@opentelemetry/sdk-logs';
import {AggregationTemporality} from '@opentelemetry/sdk-metrics';
import {TracerProvider} from '@opentelemetry/sdk-trace';
import '../setup';
import {NativeHandOffProcessor} from '../handoff/NativeHandOffProcessor';
import {attrs} from '../handoff/toSeamSpan';
import {sequentialIds} from '../internal/testMode';
import type {Otel, SeamConfig, SeamSignal} from '../native/Otel.nitro';
import {getOtel} from '../native/otel';
import {attachAppStart} from './appStart';
import {attachGlobalAttributes, globalAttributesProcessor} from './globalAttributes';
import {signals, type SdkConfig, type SdkHandle, type SignalExport} from './config';
import {nativeNames, NativeInstrumentation} from './instrumentations';
import {createMeterProvider} from './metrics';
import {noopHandle} from './noop';
import {sessionProcessor, sessionSampler, type Session} from './session';
import {register, startOnce, TAG} from './shared';

const toSeamSignal = ({url, headers, timeoutMillis, compression}: SignalExport): SeamSignal => ({
  url,
  headers: attrs(headers),
  timeoutMillis,
  compression,
});

function toSeamConfig(c: SdkConfig): SeamConfig | undefined {
  const {traces, logs, metrics} = signals(c.exportConfig);
  if (!c.serviceName || !(traces || logs || metrics)) return undefined;
  return {
    serviceName: c.serviceName,
    ...(c.serviceVersion ? {serviceVersion: c.serviceVersion} : {}),
    resourceAttributes: attrs(c.resourceAttributes),
    instrumentations: nativeNames(c.instrumentations),
    ...(traces ? {traces: toSeamSignal(traces)} : {}),
    ...(logs ? {logs: toSeamSignal(logs)} : {}),
    ...(metrics ? {metrics: toSeamSignal(metrics), deltaMetrics: metrics.temporalityPreference === AggregationTemporality.DELTA} : {}),
    ...c.session,
    ...(c.traceRatio !== undefined ? {traceRatio: c.traceRatio} : {}),
    ...(c.ignoreUrls ? {ignoreUrls: c.ignoreUrls} : {}),
    ...(c.propagateTraceHeaderCorsUrls ? {propagateTraceHeaderCorsUrls: c.propagateTraceHeaderCorsUrls} : {}),
    ...(c.diskBuffering?.enabled !== undefined ? {diskBuffering: c.diskBuffering.enabled} : {}),
  };
}

function nativeSession(native: Otel): () => Session {
  let s = native.getSession()!;
  AppState.addEventListener('change', state => {
    if (state === 'active') s = native.getSession() ?? s;
  });
  return () => {
    if (Date.now() >= s.startTime + s.maxLifetime) s = native.getSession() ?? s;
    return s;
  };
}

function start(config: SdkConfig | undefined): SdkHandle {
  let native;
  try {
    native = getOtel();
  } catch (e) {
    console.error(`${TAG} the native Otel module failed to load; telemetry is off.`, e);
    return noopHandle();
  }
  if (!native) {
    console.error(`${TAG} native module not found (Expo Go or a build without it); telemetry is off.`);
    return noopHandle();
  }
  const seam = config && toSeamConfig(config);
  const result = native.initialize(seam);
  if (result.error) {
    if (result.alreadyInitialized) return noopHandle();
    if (config && !seam) {
      console.error(`${TAG} serviceName and a url in exportConfig.traces, logs or metrics are required to initialize native; telemetry is off.`);
    } else {
      console.error(`${TAG} native init failed; telemetry is off: ${result.error}`);
    }
    return noopHandle();
  }
  const ignored = [
    ...(['exportConfig', 'session', 'traceRatio', 'ignoreUrls', 'propagateTraceHeaderCorsUrls', 'diskBuffering'] as const)
      .filter(key => config?.[key] !== undefined),
    ...(config?.instrumentations ?? []).filter(i => i instanceof NativeInstrumentation).map(i => i.instrumentationName),
  ];
  if (result.alreadyInitialized && ignored.length > 0) {
    console.warn(`${TAG} native was initialized first; ignored from JS: ${ignored.join(', ')}.`);
  }

  attachGlobalAttributes(native);
  attachAppStart(native);
  const session = nativeSession(native);
  const stampSession = sessionProcessor(session);
  const handOff = new NativeHandOffProcessor(native, result.deltaMetrics);
  const provider = new TracerProvider({
    resource: emptyResource(),
    sampler: sessionSampler(session, result.traceRatio, config?.sampler),
    spanLimits: config?.spanLimits,
    ...(result.testMode ? {idGenerator: sequentialIds('0a')} : {}),
    spanProcessors: [
      globalAttributesProcessor,
      stampSession,
      ...(config?.spanProcessors ?? []),
      handOff,
    ],
  });
  let loggerProvider: LoggerProvider | undefined;
  if (result.logs) {
    const processors = config?.logRecordProcessors ?? [];
    loggerProvider = new LoggerProvider({
      resource: emptyResource(),
      logRecordLimits: config?.logRecordLimits,
      processors: [stampSession, globalAttributesProcessor, ...(typeof processors === 'function' ? processors(handOff) : [...processors, handOff])],
    });
  }
  const meterProvider = result.metrics ? createMeterProvider(handOff, emptyResource(), result.testMode, config?.views) : undefined;
  if (meterProvider)
    AppState.addEventListener('change', state => {
      if (state === 'background') void meterProvider.forceFlush();
    });
  return register(provider, {...result, propagators: config?.propagators}, config?.instrumentations, loggerProvider, meterProvider, () => native.shutdown());
}

export const startReactNativeSdk = (config?: SdkConfig): SdkHandle => startOnce(start, config);
