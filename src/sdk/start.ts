import {emptyResource} from '@opentelemetry/resources';
import {AppState} from 'react-native';
import {LoggerProvider} from '@opentelemetry/sdk-logs';
import {TracerProvider} from '@opentelemetry/sdk-trace';
import '../setup';
import {NativeHandOffProcessor} from '../handoff/NativeHandOffProcessor';
import {attrs} from '../handoff/toSeamSpan';
import {sequentialIds} from '../internal/testMode';
import type {SeamConfig, SeamSignal} from '../native/Otel.nitro';
import {getOtel} from '../native/otel';
import {attachAppStart} from './appStart';
import {attachGlobalAttributes, globalAttributesProcessor} from './globalAttributes';
import {signals, type SdkConfig, type SdkHandle, type SignalExport} from './config';
import {reportErrors} from './errors';
import {createMeterProvider} from './metrics';
import {noopHandle} from './noop';
import {sessionProcessor, sessionSampler} from './session';
import {register, startOnce, TAG} from './shared';

const toSeamSignal = ({url, headers}: SignalExport): SeamSignal => ({url, headers: attrs(headers)});

function toSeamConfig(c: SdkConfig): SeamConfig | undefined {
  const {traces, logs, metrics} = signals(c.exportConfig);
  if (!c.serviceName || !(traces || logs || metrics)) return undefined;
  return {
    serviceName: c.serviceName,
    ...(c.serviceVersion ? {serviceVersion: c.serviceVersion} : {}),
    resourceAttributes: attrs(c.resourceAttributes),
    ...(traces ? {traces: toSeamSignal(traces)} : {}),
    ...(logs ? {logs: toSeamSignal(logs)} : {}),
    ...(metrics ? {metrics: toSeamSignal(metrics)} : {}),
    ...c.session,
    ...(c.traceRatio !== undefined ? {traceRatio: c.traceRatio} : {}),
    ...(c.ignoreUrls ? {ignoreUrls: c.ignoreUrls} : {}),
    ...(c.propagateTraceHeaderCorsUrls ? {propagateTraceHeaderCorsUrls: c.propagateTraceHeaderCorsUrls} : {}),
    ...(c.diskBuffering?.enabled !== undefined ? {diskBuffering: c.diskBuffering.enabled} : {}),
    ...(c.enabled !== undefined ? {enabled: c.enabled} : {}),
  };
}

const FATAL_FLUSH_TIMEOUT_MS = 2000;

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
  const setEnabled = (enabled: boolean) => native.setEnabled(enabled);
  const seam = config && toSeamConfig(config);
  const result = native.initialize(seam);
  if (result.error) {
    if (result.alreadyInitialized) return noopHandle(setEnabled);
    if (config && !seam) {
      console.error(`${TAG} serviceName and a url in exportConfig.traces, logs or metrics are required to initialize native; telemetry is off.`);
    } else {
      console.error(`${TAG} native init failed; telemetry is off: ${result.error}`);
    }
    return noopHandle(setEnabled);
  }
  const ignored = (['exportConfig', 'session', 'traceRatio', 'ignoreUrls', 'propagateTraceHeaderCorsUrls', 'diskBuffering', 'enabled'] as const)
    .filter(key => config?.[key] !== undefined);
  if (result.alreadyInitialized && ignored.length > 0) {
    console.warn(`${TAG} native was initialized first; ignored from JS: ${ignored.join(', ')}.`);
  }

  attachGlobalAttributes(native);
  attachAppStart(native);
  const session = () => native.getSession();
  const isEnabled = () => session() !== undefined;
  const stampSession = sessionProcessor(session);
  const handOff = new NativeHandOffProcessor(native);
  const provider = new TracerProvider({
    resource: emptyResource(),
    sampler: sessionSampler(session, result.traceRatio),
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
    loggerProvider = new LoggerProvider({
      resource: emptyResource(),
      processors: [globalAttributesProcessor, stampSession, handOff],
    });
    reportErrors(loggerProvider, () => native.flushSync(FATAL_FLUSH_TIMEOUT_MS));
  }
  const meterProvider = result.metrics ? createMeterProvider(handOff, emptyResource(), result.testMode, isEnabled) : undefined;
  if (meterProvider)
    AppState.addEventListener('change', state => {
      if (state === 'background') void meterProvider.forceFlush();
    });
  return register(provider, result, isEnabled, setEnabled, config?.instrumentations, loggerProvider, meterProvider);
}

export const startReactNativeSdk = (config?: SdkConfig): SdkHandle => startOnce(start, config);
