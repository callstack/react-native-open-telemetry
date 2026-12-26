import {contextManager} from '../setup';
import {ExportResultCode} from '@opentelemetry/core';
import {defaultResource, resourceFromAttributes} from '@opentelemetry/resources';
import {LoggerProvider, type LogRecordProcessor} from '@opentelemetry/sdk-logs';
import type {PushMetricExporter} from '@opentelemetry/sdk-metrics';
import {RandomIdGenerator, TracerProvider, type SpanProcessor} from '@opentelemetry/sdk-trace';
import {isTestModeBuild, sequentialIds, sequentialSessionId, TEST_SESSION_TIMEOUTS} from '../internal/testMode';
import pkg from 'react-native-open-telemetry/package.json';
import {attachAppStart} from './appStart.web';
import {signals, type SdkConfig, type SdkHandle} from './config';
import {reportErrors} from './errors.web';
import {openPipeline, type ExportPipeline} from './exportPipeline.web';
import {globalAttributesProcessor} from './globalAttributes';
import {createMeterProvider} from './metrics';
import {noopHandle} from './noop';
import {readStored, sessionProcessor, sessionSampler, store, webSession} from './session';
import {register, startOnce, TAG} from './shared';

const traceIds = new RandomIdGenerator();
const newSessionId = () =>
  traceIds.generateTraceId().replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, '$1-$2-4$3-a$4-$5').toUpperCase();

function isHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '';
  } catch {
    return false;
  }
}

const CHOICE_KEY = 'otel.enabled';

const storeChoice = (enabled: boolean) => store(CHOICE_KEY, enabled);

function start(config: SdkConfig | undefined): SdkHandle {
  const {traces, logs, metrics} = signals(config?.exportConfig);
  if (!config?.serviceName || !(traces || logs || metrics)) {
    console.error(`${TAG} serviceName and a url in exportConfig.traces, logs or metrics are required on web; telemetry is off.`);
    return noopHandle(storeChoice);
  }
  const invalid = [traces, logs, metrics].find(signal => signal && !isHttpUrl(signal.url));
  if (invalid) {
    console.error(`${TAG} invalid export url "${invalid.url}": expected http(s)://host[:port]; telemetry is off.`);
    return noopHandle(storeChoice);
  }
  const {traceRatio = 1} = config;
  if (!(traceRatio >= 0 && traceRatio <= 1)) {
    console.error(`${TAG} invalid traceRatio ${traceRatio}: expected 0 to 1; telemetry is off.`);
    return noopHandle(storeChoice);
  }
  const testMode = isTestModeBuild();
  const {serviceName, serviceVersion, resourceAttributes, spanProcessors = [], session} = config;
  const resource = defaultResource().merge(resourceFromAttributes({
    ...resourceAttributes,
    'service.name': serviceName,
    ...(serviceVersion ? {'service.version': serviceVersion} : {}),
    'telemetry.distro.name': 'react-native-open-telemetry',
    'telemetry.distro.version': pkg.version,
  }));
  const {backgroundInactivityTimeout = 15 * 60_000, maxLifetime = 4 * 60 * 60_000} = testMode ? TEST_SESSION_TIMEOUTS : (session ?? {});
  let pipeline: ExportPipeline | undefined;
  let stopped = false;
  const isEnabled = () => pipeline !== undefined;
  if (readStored<boolean>(CHOICE_KEY) ?? config.enabled ?? true) pipeline = openPipeline({traces, logs, metrics});
  const {current, end: endSession} = webSession(
    backgroundInactivityTimeout, maxLifetime, session?.sampleRatio ?? 1, testMode ? sequentialSessionId : newSessionId, isEnabled);
  const stampSession = sessionProcessor(current);
  const applyChoice = (enabled: boolean) => {
    if (enabled === isEnabled() || (enabled && stopped)) return;
    endSession();
    pipeline?.discard();
    pipeline = enabled ? openPipeline({traces, logs, metrics}) : undefined;
    attachAppStart(false);
  };
  const setEnabled = (enabled: boolean) => {
    storeChoice(enabled);
    applyChoice(enabled);
  };
  if (typeof window !== 'undefined')
    window.addEventListener('storage', ({key, newValue}) => {
      if (key === CHOICE_KEY && newValue !== null) applyChoice(newValue === 'true');
    });
  const toPipeline: SpanProcessor & LogRecordProcessor = {
    onStart: () => {},
    onEnd: span => pipeline?.spans?.onEnd(span),
    onEmit: record => pipeline?.records?.onEmit(record),
    forceFlush: async () => void (await Promise.all([pipeline?.spans?.forceFlush(), pipeline?.records?.forceFlush()])),
    shutdown: async () => void (await Promise.all([pipeline?.spans?.shutdown(), pipeline?.records?.shutdown()])),
  };
  const metricsToPipeline: PushMetricExporter = {
    export: (batch, done) => (pipeline?.metrics ? pipeline.metrics.export(batch, done) : done({code: ExportResultCode.SUCCESS})),
    forceFlush: async () => pipeline?.metrics?.forceFlush(),
    shutdown: async () => pipeline?.metrics?.shutdown(),
  };
  const loggerProvider = logs && new LoggerProvider({
    resource,
    processors: [globalAttributesProcessor, stampSession, toPipeline],
  });
  const meterProvider = metrics && createMeterProvider(metricsToPipeline, resource, testMode, isEnabled);
  if (meterProvider && typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void meterProvider.forceFlush();
    });
  const handle = register(
    new TracerProvider({
      resource,
      sampler: sessionSampler(current, traceRatio),
      ...(testMode ? {idGenerator: sequentialIds('0a')} : {}),
      spanProcessors: [
        globalAttributesProcessor,
        stampSession,
        ...spanProcessors,
        toPipeline,
      ],
    }),
    config,
    isEnabled,
    setEnabled,
    config.instrumentations,
    loggerProvider,
    meterProvider,
  );
  attachAppStart(isEnabled());
  if (loggerProvider) reportErrors(loggerProvider, contextManager);
  return {
    ...handle,
    shutdown: async () => {
      stopped = true;
      await handle.shutdown();
    },
  };
}

export const startReactNativeSdk = (config?: SdkConfig): SdkHandle => startOnce(start, config);
