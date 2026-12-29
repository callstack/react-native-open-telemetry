import {contextManager} from '../setup';
import {OTLPLogExporter} from '@opentelemetry/exporter-logs-otlp-proto';
import {OTLPMetricExporter} from '@opentelemetry/exporter-metrics-otlp-proto';
import {OTLPTraceExporter} from '@opentelemetry/exporter-trace-otlp-proto';
import {defaultResource, resourceFromAttributes} from '@opentelemetry/resources';
import {BatchLogRecordProcessor, LoggerProvider} from '@opentelemetry/sdk-logs';
import {BatchSpanProcessor, RandomIdGenerator, TracerProvider} from '@opentelemetry/sdk-trace';
import {isTestModeBuild, sequentialIds, sequentialSessionId, TEST_SESSION_TIMEOUTS} from '../internal/testMode';
import pkg from 'react-native-open-telemetry/package.json';
import {attachAppStart} from './appStart.web';
import {signals, type SdkConfig, type SdkHandle, type SignalExport} from './config';
import {reportErrors} from './errors.web';
import {globalAttributesProcessor} from './globalAttributes';
import {createMeterProvider} from './metrics';
import {noopHandle} from './noop';
import {sessionProcessor, sessionSampler, webSession} from './session';
import {register, startOnce, TAG} from './shared';

const traceIds = new RandomIdGenerator();
const newSessionId = () =>
  traceIds.generateTraceId().replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, '$1-$2-4$3-a$4-$5').toUpperCase();

const browserOptions = <T extends SignalExport>({compression: _nodeOnly, ...options}: T) => options;

function isHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '';
  } catch {
    return false;
  }
}

function start(config: SdkConfig | undefined): SdkHandle {
  const {traces, logs, metrics} = signals(config?.exportConfig);
  if (!config?.serviceName || !(traces || logs || metrics)) {
    console.error(`${TAG} serviceName and a url in exportConfig.traces, logs or metrics are required on web; telemetry is off.`);
    return noopHandle();
  }
  const invalid = [traces, logs, metrics].find(signal => signal && !isHttpUrl(signal.url));
  if (invalid) {
    console.error(`${TAG} invalid export url "${invalid.url}": expected http(s)://host[:port]; telemetry is off.`);
    return noopHandle();
  }
  const {traceRatio = 1} = config;
  if (!(traceRatio >= 0 && traceRatio <= 1)) {
    console.error(`${TAG} invalid traceRatio ${traceRatio}: expected 0 to 1; telemetry is off.`);
    return noopHandle();
  }
  const testMode = isTestModeBuild();
  const {serviceName, serviceVersion, resourceAttributes, spanProcessors = [], logRecordProcessors = [], views, session} = config;
  const resource = defaultResource().merge(resourceFromAttributes({
    ...resourceAttributes,
    'service.name': serviceName,
    ...(serviceVersion ? {'service.version': serviceVersion} : {}),
    'telemetry.distro.name': 'react-native-open-telemetry',
    'telemetry.distro.version': pkg.version,
  }));
  const {backgroundInactivityTimeout = 15 * 60_000, maxLifetime = 4 * 60 * 60_000} = testMode ? TEST_SESSION_TIMEOUTS : (session ?? {});
  const {current, end} = webSession(backgroundInactivityTimeout, maxLifetime, session?.sampleRatio ?? 1, testMode ? sequentialSessionId : newSessionId);
  const stampSession = sessionProcessor(current);
  const logBatch = logs && new BatchLogRecordProcessor({exporter: new OTLPLogExporter(browserOptions(logs))});
  const loggerProvider = logBatch && new LoggerProvider({
    resource,
    logRecordLimits: config.logRecordLimits,
    processors: [stampSession, globalAttributesProcessor, ...(typeof logRecordProcessors === 'function' ? logRecordProcessors(logBatch) : [...logRecordProcessors, logBatch])],
  });
  const meterProvider = metrics && createMeterProvider(new OTLPMetricExporter(browserOptions(metrics)), resource, testMode, views);
  if (meterProvider && typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void meterProvider.forceFlush();
    });
  const handle = register(
    new TracerProvider({
      resource,
      sampler: sessionSampler(current, traceRatio, config.sampler),
      spanLimits: config.spanLimits,
      ...(testMode ? {idGenerator: sequentialIds('0a')} : {}),
      spanProcessors: [
        globalAttributesProcessor,
        stampSession,
        ...spanProcessors,
        ...(traces ? [new BatchSpanProcessor({exporter: new OTLPTraceExporter(browserOptions(traces))})] : []),
      ],
    }),
    config,
    config.instrumentations,
    loggerProvider,
    meterProvider,
    end,
  );
  attachAppStart();
  if (loggerProvider) reportErrors(loggerProvider, contextManager);
  return handle;
}

export const startReactNativeSdk = (config?: SdkConfig): SdkHandle => startOnce(start, config);
