import {context, createNoopMeter, logs, metrics, propagation, ROOT_CONTEXT, SeverityNumber, trace, type ProxyTracerProvider} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';
import {W3CTraceContextPropagator} from '@opentelemetry/core';
import {BatchLogRecordProcessor, InMemoryLogRecordExporter} from '@opentelemetry/sdk-logs';
import {AggregationTemporality, AggregationType, type ViewOptions} from '@opentelemetry/sdk-metrics';
import {AlwaysOnSampler, InMemorySpanExporter, SamplingDecision, SimpleSpanProcessor, type Sampler} from '@opentelemetry/sdk-trace';
import {AppState} from 'react-native';
import type {Otel, SeamAttribute, SeamConfig, SeamInitResult, SeamLog, SeamScopeMetrics, SeamSession, SeamSpan} from '../native/Otel.nitro';
import ExceptionsManager from 'react-native/Libraries/Core/ExceptionsManager';
import reactNativeRejectionTracking from 'react-native/Libraries/promiseRejectionTrackingOptions';
import {MARKER} from '../context/patch';
import {DEGRADED_ATTR, markDegraded} from '../context/scope';
import {CrashInstrumentation} from '../crash/CrashInstrumentation';
import {ErrorsInstrumentation} from '../errors/ErrorsInstrumentation';
import {getOtel} from '../native/otel';
import {NetworkInstrumentation} from '../network/NetworkInstrumentation';
import {getAppStart, markAppReady} from './appStart';
import type {SdkConfig} from './config';
import {FilteringLogRecordProcessor} from './FilteringLogRecordProcessor';
import {setGlobalAttributes} from './globalAttributes';
import {stampProcessor} from './stampProcessor';
import {startReactNativeSdk} from './start';

jest.mock('../native/otel', () => ({getOtel: jest.fn()}));
jest.mock('react-native-nitro-modules', () => {
  throw new Error('Failed to get NitroModules');
});
jest.mock('react-native', () => ({AppState: {addEventListener: jest.fn()}, TurboModuleRegistry: {get: () => null}}));
jest.mock('react-native/Libraries/Core/ExceptionsManager', () => ({__esModule: true, default: {}}));
jest.mock('react-native/Libraries/promiseRejectionTrackingOptions', () => ({
  __esModule: true,
  default: {onUnhandled: jest.fn(), onHandled: jest.fn()},
}));

const CONFIG = {serviceName: 'shop', exportConfig: {traces: {url: 'https://collector.example.com:4318/v1/traces'}}};

function fakeOtel({
  initialized = false,
  testMode = false,
  error,
  globals = {},
  traceRatio = 1,
  ignoreUrls = [],
  propagateTraceHeaderCorsUrls = ['*'],
  logs = true,
  metrics: metricsOn = false,
  deltaMetrics = false,
}: Partial<SeamInitResult> & {initialized?: boolean; globals?: Record<string, SeamAttribute['value']>} = {}) {
  const resolved = {testMode, traceRatio, ignoreUrls, propagateTraceHeaderCorsUrls, logs, metrics: metricsOn, deltaMetrics};
  const calls: (SeamConfig | undefined)[] = [];
  const spans: SeamSpan[] = [];
  const records: SeamLog[] = [];
  const handedMetrics: SeamScopeMetrics[] = [];
  const session: SeamSession = {id: 's1', startTime: 0, maxLifetime: Infinity, sampled: true};
  const otel = {
    getAppStart: jest.fn(() => ({startTime: Date.now() - 2_000, spanContext: {traceId: '0d'.repeat(16), spanId: '0d'.repeat(8), traceFlags: 1}})),
    claimAppReady: jest.fn(() => true),
    getSession: jest.fn(() => ({...session})),
    initialize(cfg?: SeamConfig) {
      calls.push(cfg);
      if (error) return {alreadyInitialized: initialized, ...resolved, error};
      if (initialized) return {alreadyInitialized: true, ...resolved};
      if (!cfg) return {alreadyInitialized: false, ...resolved, error: 'no config'};
      initialized = true;
      return {alreadyInitialized: false, ...resolved};
    },
    handOff: (s: SeamSpan[]) => spans.push(...s),
    handOffLogs: (l: SeamLog[]) => records.push(...l),
    handOffMetrics: (m: SeamScopeMetrics[]) => handedMetrics.push(...m),
    flush: jest.fn(async () => {}),
    shutdown: jest.fn(async () => {}),
    flushSync: jest.fn(),
    setGlobalAttributes(set: SeamAttribute[], remove: string[]) {
      for (const key of remove) delete globals[key];
      for (const a of set) globals[a.key] = a.value;
      return Object.entries(globals).map(([key, value]) => ({key, value}));
    },
  } as unknown as Otel;
  jest.mocked(getOtel).mockReturnValue(otel);
  return {calls, spans, records, handedMetrics, globals, otel, session};
}

let err: jest.SpyInstance;
let warn: jest.SpyInstance;
let appHandler: jest.Mock;
let reactNativeHandler: jest.Mock;
let rejectionTracking: RejectionTracking;
beforeEach(() => {
  rejectionTracking = undefined as unknown as RejectionTracking;
  reactNativeHandler = jest.fn();
  appHandler = jest.fn((error, isFatal) => ExceptionsManager.handleException(error, isFatal));
  ExceptionsManager.handleException = reactNativeHandler;
  let globalHandler = appHandler as (error: unknown, isFatal?: boolean) => void;
  Object.assign(globalThis, {
    __DEV__: true,
    ErrorUtils: {getGlobalHandler: () => globalHandler, setGlobalHandler: (h: typeof globalHandler) => (globalHandler = h)},
    HermesInternal: {enablePromiseRejectionTracker: (options: RejectionTracking) => (rejectionTracking = options)},
  });
  const marker = (globalThis as any)[MARKER];
  delete marker.handle;
  delete marker.warned;
  trace.disable();
  propagation.disable();
  metrics.disable();
  logs.disable();
  jest.mocked(getOtel).mockReset();
  err = jest.spyOn(console, 'error').mockImplementation(() => {});
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const isNoop = (h: ReturnType<typeof startReactNativeSdk>) =>
  !h.tracerProvider.getTracer('t').startSpan('s').isRecording();

test('attaches when native is initialized', () => {
  const {calls, spans} = fakeOtel({initialized: true});
  const h = startReactNativeSdk(CONFIG);
  expect(calls).toHaveLength(1);
  expect(warn).toHaveBeenCalledTimes(1);
  h.tracerProvider.getTracer('t').startSpan('s').end();
  expect(spans.map(s => s.name)).toEqual(['s']);
  expect(err).not.toHaveBeenCalled();
});

test('initializes native when it is not', () => {
  const {calls, spans} = fakeOtel();
  const h = startReactNativeSdk({
    serviceName: 'shop',
    serviceVersion: '1.2.3',
    resourceAttributes: {'deployment.environment.name': 'prod', n: 3, dropped: [1, 'x'] as any},
    exportConfig: {
      headers: {'x-api-key': 'k', 'x-dataset': 'shared'},
      timeoutMillis: 5_000,
      compression: 'none',
      traces: {url: 'https://collector.example.com:4318/v1/traces', timeoutMillis: undefined, compression: undefined},
      logs: {url: 'https://collector.example.com:4318/v1/logs', headers: {'x-dataset': 'errors'}, timeoutMillis: 1_000, compression: 'gzip'},
      metrics: {url: 'https://collector.example.com:4318/v1/metrics'},
    },
    diskBuffering: {enabled: false},
    instrumentations: [new NetworkInstrumentation(), new ErrorsInstrumentation(), new CrashInstrumentation()],
  });
  expect(calls).toEqual([
    {
      serviceName: 'shop',
      serviceVersion: '1.2.3',
      resourceAttributes: [
        {key: 'deployment.environment.name', value: 'prod'},
        {key: 'n', value: 3},
      ],
      instrumentations: ['network', 'crash'],
      traces: {
        url: 'https://collector.example.com:4318/v1/traces',
        headers: [{key: 'x-api-key', value: 'k'}, {key: 'x-dataset', value: 'shared'}],
        timeoutMillis: 5_000,
        compression: 'none',
      },
      logs: {
        url: 'https://collector.example.com:4318/v1/logs',
        headers: [{key: 'x-api-key', value: 'k'}, {key: 'x-dataset', value: 'errors'}],
        timeoutMillis: 1_000,
        compression: 'gzip',
      },
      metrics: {
        url: 'https://collector.example.com:4318/v1/metrics',
        headers: [{key: 'x-api-key', value: 'k'}, {key: 'x-dataset', value: 'shared'}],
        timeoutMillis: 5_000,
        compression: 'none',
      },
      deltaMetrics: false,
      diskBuffering: false,
    },
  ]);
  expect(warn).not.toHaveBeenCalled();
  h.tracerProvider.getTracer('t').startSpan('s').end();
  expect(spans).toHaveLength(1);
});

test('no native module returns a no-op handle and logs once', async () => {
  const {getOtel: actualGetOtel} = jest.requireActual<typeof import('../native/otel')>('../native/otel');
  jest.mocked(getOtel).mockImplementation(actualGetOtel);
  const h = startReactNativeSdk(CONFIG);
  expect(err.mock.calls).toEqual([[expect.stringMatching(/native module not found/)]]);
  expect(isNoop(h)).toBe(true);
  await h.forceFlush();
  await h.shutdown();
  expect(startReactNativeSdk(CONFIG)).toBe(h);
  expect(err).toHaveBeenCalledTimes(1);
});

test('init error returns a no-op handle and logs once', () => {
  fakeOtel({error: 'invalid exportUrl'});
  const h = startReactNativeSdk(CONFIG);
  expect(err).toHaveBeenCalledTimes(1);
  expect(String(err.mock.calls[0])).toMatch(/invalid exportUrl/);
  expect(isNoop(h)).toBe(true);
});

test('without a serviceName, native is still initialized', () => {
  const {calls} = fakeOtel();
  const h = startReactNativeSdk({exportConfig: CONFIG.exportConfig});
  expect(calls).toMatchObject([{serviceName: ''}]);
  expect(isNoop(h)).toBe(false);
  expect(err).not.toHaveBeenCalled();
});

test('a partial config names the missing fields, not native\'s "no config"', () => {
  const {calls} = fakeOtel();
  expect(isNoop(startReactNativeSdk({serviceName: 'shop'}))).toBe(true);
  expect(calls).toEqual([undefined]);
  expect(err).toHaveBeenCalledTimes(1);
  expect(String(err.mock.calls[0])).toMatch(/a url in exportConfig\.traces, logs or metrics is required/);
});

test('a failed native-first init (sticky) was reported by native: no second report', () => {
  fakeOtel({initialized: true, error: 'invalid exportUrl'});
  const h = startReactNativeSdk();
  expect(err).not.toHaveBeenCalled();
  expect(isNoop(h)).toBe(true);
});

test('never throws on missing config', () => {
  fakeOtel();
  expect(isNoop(startReactNativeSdk())).toBe(true);
  expect(err).toHaveBeenCalledTimes(1);

  delete (globalThis as any)[MARKER].handle;
  jest.mocked(getOtel).mockImplementation(() => {
    throw new Error('HybridObject constructor failed');
  });
  expect(isNoop(startReactNativeSdk(CONFIG))).toBe(true);
  expect(err).toHaveBeenCalledTimes(2);
});

test('second call returns the first handle with one warning', () => {
  fakeOtel({initialized: true});
  const h = startReactNativeSdk();
  expect(startReactNativeSdk()).toBe(h);
  expect(startReactNativeSdk()).toBe(h);
  expect(warn).toHaveBeenCalledTimes(1);
  jest.isolateModules(() => expect(require('./start').startReactNativeSdk()).toBe(h));
});

test('user span processors still see spans', () => {
  const {spans} = fakeOtel({initialized: true});
  const exporter = new InMemorySpanExporter();
  const h = startReactNativeSdk({spanProcessors: [new SimpleSpanProcessor({exporter})]});
  h.tracerProvider.getTracer('t').startSpan('s').end();
  expect(exporter.getFinishedSpans().map(s => s.name)).toEqual(['s']);
  expect(spans).toHaveLength(1);
});

test('user log record processors change what native gets, and are flushed and shut down with the SDK', async () => {
  const {records} = fakeOtel({initialized: true});
  const exporter = new InMemoryLogRecordExporter();
  const shutdown = jest.spyOn(exporter, 'shutdown');
  const h = startReactNativeSdk({logRecordProcessors: [stampProcessor(() => ({tagged: true})), new BatchLogRecordProcessor({exporter})]});
  h.loggerProvider.getLogger('t').emit({body: 'log'});
  expect(records[0]!.attributes).toContainEqual({key: 'tagged', value: true});
  await h.forceFlush();
  expect(exporter.getFinishedLogRecords()).toHaveLength(1);
  await h.shutdown();
  expect(shutdown).toHaveBeenCalled();
});

test('a filtered log record never reaches native, and your own exporter still gets it', async () => {
  const {records} = fakeOtel({initialized: true});
  const exporter = new InMemoryLogRecordExporter();
  const h = startReactNativeSdk({
    logRecordProcessors: sdkProcessor => [
      new BatchLogRecordProcessor({exporter}),
      new FilteringLogRecordProcessor(sdkProcessor, ({body}) => body !== 'noise'),
    ],
  });
  const logger = h.loggerProvider.getLogger('t');
  logger.emit({body: 'noise'});
  logger.emit({body: 'kept'});
  await h.forceFlush();
  expect(records.map(r => r.body)).toEqual([{value: 'kept'}]);
  expect(exporter.getFinishedLogRecords()).toHaveLength(2);
});

test('with delta, native gets what was added since the last export, and up-down counters as totals', async () => {
  const {calls, handedMetrics} = fakeOtel({metrics: true, deltaMetrics: true});
  const metricExport = {url: 'https://c.example.com/v1/metrics', temporalityPreference: AggregationTemporality.DELTA};
  const h = startReactNativeSdk({serviceName: 'shop', exportConfig: {metrics: metricExport}});
  expect(calls[0]).toMatchObject({deltaMetrics: true});
  const meter = h.meterProvider.getMeter('cart');
  const [adds, size] = [meter.createCounter('adds'), meter.createUpDownCounter('size')];
  for (const count of [2, 3]) {
    adds.add(count);
    size.add(count);
    await h.forceFlush();
  }
  const exported = handedMetrics.flatMap(m => m.metrics).map(({name, isDelta, points}) => [name, isDelta, points[0]!.value]);
  expect(exported).toEqual([['adds', true, 2], ['size', false, 2], ['adds', true, 3], ['size', false, 5]]);
  await h.shutdown();
});

test('views change the metrics native gets', async () => {
  const {handedMetrics} = fakeOtel({metrics: true});
  const aggregation = {type: AggregationType.EXPLICIT_BUCKET_HISTOGRAM, options: {boundaries: [1, 5]}} satisfies ViewOptions['aggregation'];
  const h = startReactNativeSdk({...CONFIG, views: [{instrumentName: 'load', aggregation}]});
  h.meterProvider.getMeter('cart').createHistogram('load').record(3);
  await h.forceFlush();
  expect(handedMetrics[0]!.metrics[0]!.points[0]!.value).toMatchObject({boundaries: [1, 5], counts: [0, 1, 0]});
  await h.shutdown();
});

test('an invalid view turns off JS metrics only', async () => {
  const {spans, handedMetrics, otel} = fakeOtel({metrics: true});
  const h = startReactNativeSdk({...CONFIG, views: [{instrumentName: 'http.*', name: 'renamed'}]});
  expect(err).toHaveBeenCalledTimes(1);
  h.meterProvider.getMeter('cart').createCounter('adds').add(1);
  h.tracerProvider.getTracer('t').startSpan('s').end();
  await h.forceFlush();
  expect([spans.length, handedMetrics.length]).toEqual([1, 0]);
  await h.shutdown();
  expect(otel.shutdown).toHaveBeenCalled();
});

class Pings extends InstrumentationBase {
  protected override _onEnable() {
    this.tracer.startSpan('span').end();
    this.logger.emit({body: 'log'});
  }
}

test('instrumentations send spans and logs through this SDK until shutdown', async () => {
  const {spans, records} = fakeOtel({initialized: true});
  const pings = new Pings('pings', '', {});
  const h = startReactNativeSdk({instrumentations: [pings]});
  expect([spans.length, records.length]).toEqual([1, 1]);
  await h.shutdown();
  expect(pings.isEnabled()).toBe(false);
});

test('an instrumentation that throws does not stop the SDK, the other instrumentations or the shutdown', async () => {
  const {spans, otel} = fakeOtel({initialized: true});
  const fail = () => {
    throw new Error('broken');
  };
  const broken = {instrumentationName: 'broken', instrumentationVersion: '', isEnabled: () => false, enable: fail, disable: fail};
  const h = startReactNativeSdk({instrumentations: [broken, new Pings('pings', '', {})]});
  expect(isNoop(h)).toBe(false);
  expect(spans.map(s => s.name)).toEqual(['span']);
  await h.shutdown();
  expect(otel.shutdown).toHaveBeenCalled();
});

test('without instrumentations nothing is hooked and the app still exports its own telemetry', async () => {
  const {spans, records, handedMetrics} = fakeOtel({metrics: true});
  const {fetch, XMLHttpRequest} = globalThis;
  const h = startReactNativeSdk(CONFIG);
  trace.getTracer('app').startSpan('work').end();
  logs.getLogger('app').emit({body: 'hello'});
  metrics.getMeter('app').createCounter('orders').add(1);
  await h.forceFlush();
  expect([spans.length, records.length, handedMetrics.length]).toEqual([1, 1, 1]);
  expect([globalThis.fetch, globalThis.XMLHttpRequest]).toEqual([fetch, XMLHttpRequest]);
  expect(ErrorUtils.getGlobalHandler()).toBe(appHandler);
});

test('a native instrumentation given after a native-first init is ignored with a warning', () => {
  fakeOtel({initialized: true});
  startReactNativeSdk({instrumentations: [new NetworkInstrumentation(), new CrashInstrumentation()]});
  expect(warn.mock.calls).toEqual([[expect.stringMatching(/ignored from JS: react-native-open-telemetry\/crash\.$/)]]);
});

test('metrics from the global API are handed to native on flush and when the app goes to background', async () => {
  const {handedMetrics} = fakeOtel({metrics: true});
  const h = startReactNativeSdk(CONFIG);
  const adds = metrics.getMeter('cart', '1.0.0').createCounter('adds');
  adds.add(1, {screen: 'home'});
  await h.forceFlush();
  const handedOff = () => handedMetrics.map(({scope, metrics: [adds]}) => [scope.name, scope.version, adds!.name, adds!.points[0]!.value]);
  expect(handedOff()).toEqual([['cart', '1.0.0', 'adds', 1]]);
  adds.add(1, {screen: 'home'});
  for (const [, onChange] of jest.mocked(AppState.addEventListener).mock.calls) onChange('background');
  await new Promise(setImmediate);
  expect(handedOff().at(-1)).toEqual(['cart', '1.0.0', 'adds', 2]);
  await h.shutdown();
});

test('without a metrics url in native, JS metrics are off', async () => {
  const {handedMetrics} = fakeOtel();
  const h = startReactNativeSdk(CONFIG);
  h.meterProvider.getMeter('cart').createCounter('adds').add(1);
  metrics.getMeter('cart').createCounter('adds').add(1);
  await h.forceFlush();
  expect(handedMetrics).toEqual([]);
});

test('logs from the global API are handed to native through the registered provider', async () => {
  const {records} = fakeOtel({initialized: true});
  const h = startReactNativeSdk(CONFIG);
  logs.getLogger('shop.logs', '1.0.0').emit({body: 'saved', severityNumber: SeverityNumber.INFO, attributes: {'order.id': 'o-1'}});
  setGlobalAttributes({'order.id': 'global', plan: 'free', 'session.id': 'global'});
  logs.getLogger('shop.logs').emit({body: {nested: {left: undefined, kept: 1}}, severityText: 'notice', attributes: {'order.id': 'own'}});
  await h.forceFlush();
  expect(records.map(r => [r.scope.version, r.body, r.severity, r.severityText])).toEqual([
    ['1.0.0', {value: 'saved'}, SeverityNumber.INFO, undefined],
    [undefined, {value: {nested: {kept: 1}}}, SeverityNumber.UNSPECIFIED, 'notice'],
  ]);
  expect(records[1]!.attributes).toEqual(expect.arrayContaining([
    {key: 'order.id', value: 'own'}, {key: 'plan', value: 'free'}, {key: 'session.id', value: 's1'},
  ]));
  setGlobalAttributes({'order.id': null, plan: null, 'session.id': null});
  await h.shutdown();
});

test('without a logs url in native, the global logger stays a no-op', async () => {
  const {records} = fakeOtel({logs: false});
  const h = startReactNativeSdk(CONFIG);
  logs.getLogger('shop.logs').emit({body: 'dropped'});
  h.loggerProvider.getLogger('shop.logs').emit({body: 'dropped'});
  await h.forceFlush();
  expect(records).toEqual([]);
});

test('globals that something else registered are named in one error', () => {
  fakeOtel({metrics: true});
  propagation.setGlobalPropagator({inject() {}, extract: context => context, fields: () => []});
  metrics.setGlobalMeterProvider({getMeter: createNoopMeter});
  startReactNativeSdk(CONFIG);
  expect(err).toHaveBeenCalledTimes(1);
  expect(err.mock.calls[0]![0]).toContain('global propagation, metrics of');
});

test('test-mode native gives 0a ids', () => {
  fakeOtel({initialized: true, testMode: true});
  const span = startReactNativeSdk().tracerProvider.getTracer('t').startSpan('s');
  expect(span.spanContext().traceId).toBe('0a' + '1'.padStart(30, '0'));
  expect(span.spanContext().spanId).toBe('0a' + '1'.padStart(14, '0'));
});

test('global provider is the returned provider, its tracers carry the degraded flag', () => {
  fakeOtel({initialized: true});
  const h = startReactNativeSdk();
  expect((trace.getTracerProvider() as ProxyTracerProvider).getDelegate()).toBe(h.tracerProvider);
  const scope = (h.tracerProvider.getTracer('t') as any).instrumentationScope;
  expect(scope.attributes ?? {}).toEqual({});
  markDegraded();
  expect(scope.attributes).toEqual({[DEGRADED_ATTR]: true});
  expect((trace.getTracer('later') as any).instrumentationScope.attributes).toEqual({[DEGRADED_ATTR]: true});
});

const spanAttrs = (s: SeamSpan) => Object.fromEntries(s.attributes.map(a => [a.key, a.value]));

test('global attributes set before start reach native; values native kept across a JS reload come back', () => {
  const {spans, globals, otel} = fakeOtel({initialized: true, globals: {'user.tier': 'pro', 'removed.early': 1}});
  jest.isolateModules(() => {
    jest.mocked(require('../native/otel').getOtel).mockReturnValue(otel);
    require('./globalAttributes').setGlobalAttributes({'app.screen.name': 'Cart', 'removed.early': null});
    require('./start').startReactNativeSdk().tracerProvider.getTracer('t').startSpan('s').end();
  });
  expect(globals).toEqual({'user.tier': 'pro', 'app.screen.name': 'Cart'});
  expect(spanAttrs(spans[0]!)).toEqual({'user.tier': 'pro', 'app.screen.name': 'Cart', 'session.id': 's1'});
});

test('a span keeps the global value from its start, which overwrites its own start attributes; null removes', () => {
  const {spans} = fakeOtel({initialized: true});
  const tracer = startReactNativeSdk().tracerProvider.getTracer('t');
  setGlobalAttributes({'app.screen.name': 'Cart'});
  const onCart = tracer.startSpan('on_cart', {attributes: {'app.screen.name': 'Modal', own: 1}});
  setGlobalAttributes({'app.screen.name': 'Pay'});
  onCart.end();
  setGlobalAttributes({'app.screen.name': null});
  tracer.startSpan('after_clear').end();
  expect(spans.map(spanAttrs)).toEqual([
    {'app.screen.name': 'Cart', own: 1, 'session.id': 's1'},
    {'session.id': 's1'},
  ]);
});

test('JS spans carry the native session from their start; JS re-reads it on active and once the max lifetime passed', () => {
  const {spans, otel, session} = fakeOtel({initialized: true});
  Object.assign(session, {startTime: 1_000, maxLifetime: 500});
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_200);
  const tracer = startReactNativeSdk().tracerProvider.getTracer('t');
  const onChange = jest.mocked(AppState.addEventListener).mock.calls.at(-1)![1];
  tracer.startSpan('first').end();
  Object.assign(session, {id: 's2', previousId: 's1', startTime: 1_250});
  tracer.startSpan('still_first').end();
  onChange('active');
  tracer.startSpan('after_active').end();
  Object.assign(session, {id: 's3', previousId: 's2', startTime: 1_750});
  now.mockReturnValue(1_750);
  tracer.startSpan('after_max_lifetime').end();
  expect(spans.map(spanAttrs)).toEqual([
    {'session.id': 's1'},
    {'session.id': 's1'},
    {'session.id': 's2', 'session.previous_id': 's1'},
    {'session.id': 's3', 'session.previous_id': 's2'},
  ]);
  expect(otel.getSession).toHaveBeenCalledTimes(3);
});

test('shutdown() stops JS at once and reaches native after the last metrics, also when a custom processor never finishes', async () => {
  const {spans, handedMetrics, otel} = fakeOtel({initialized: true, metrics: true});
  const never = () => new Promise<void>(() => {});
  jest.mocked(otel.flush).mockImplementation(never);
  let metricsBefore = 0;
  jest.mocked(otel.shutdown).mockImplementation(async () => void (metricsBefore = handedMetrics.length));
  const h = startReactNativeSdk({spanProcessors: [{onStart() {}, onEnd() {}, forceFlush: never, shutdown: never}]});
  h.meterProvider.getMeter('t').createCounter('adds').add(1);
  void h.shutdown();
  h.tracerProvider.getTracer('t').startSpan('after').end();
  await new Promise(resolve => setTimeout(resolve));
  expect(spans).toEqual([]);
  expect(otel.shutdown).toHaveBeenCalledTimes(1);
  expect(metricsBefore).toBe(1);
});

describe('network', () => {
  const start = (config?: SdkConfig) => startReactNativeSdk({...config, instrumentations: [new NetworkInstrumentation()]});
  const API = 'https://api.example.com/orders';
  const realFetch = globalThis.fetch;
  let sent: {url: string; traceparent: string | null}[];
  const fakeFetch = async (url: string, init?: RequestInit) => {
    sent.push({url, traceparent: new Headers(init?.headers).get('traceparent')});
    return new Response();
  };
  class FakeXhr extends EventTarget {
    status = 200;
    url = '';
    traceparent: string | null = null;
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      if (name === 'traceparent') this.traceparent = value;
    }
    send() {
      sent.push({url: this.url, traceparent: this.traceparent});
      this.dispatchEvent(new Event('load'));
    }
  }
  const fetchOnXhr = Object.assign(
    async (url: string) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url);
      xhr.send();
      return new Response();
    },
    {polyfill: true},
  );

  beforeEach(() => {
    sent = [];
    (globalThis as any).XMLHttpRequest = class extends FakeXhr {};
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete (globalThis as any).XMLHttpRequest;
  });

  const FETCHES = [
    ['native fetch', fakeFetch],
    ['fetch on top of XMLHttpRequest', fetchOnXhr],
  ] as const;

  test.each(FETCHES)('%s: one client span, its traceparent reaches any origin', async (_, impl) => {
    globalThis.fetch = impl as typeof fetch;
    const {spans} = fakeOtel({initialized: true});
    start();
    await fetch(API);
    expect(spans).toHaveLength(1);
    expect(spanAttrs(spans[0]!)).toMatchObject({'http.request.method': 'GET', 'url.full': API, 'http.response.status_code': 200});
    expect(sent).toEqual([{url: API, traceparent: `00-${spans[0]!.context.traceId}-${spans[0]!.context.spanId}-01`}]);
  });

  test.each(FETCHES)('%s: the URL lists native returns decide the span and the traceparent', async (_, impl) => {
    globalThis.fetch = impl as typeof fetch;
    const {spans} = fakeOtel({
      initialized: true,
      ignoreUrls: ['*/health?full', 'https://exact.example.com/a'],
      propagateTraceHeaderCorsUrls: ['https://*.example.com/*'],
    });
    start({ignoreUrls: ['*'], propagateTraceHeaderCorsUrls: []});
    const urls = [
      'https://api.example.com/health?full',
      'https://exact.example.com/a',
      'https://exact.example.com/a/b',
      'https://api.examplexcom/a',
    ];
    for (const url of urls) await fetch(url);
    expect(spans.map(s => spanAttrs(s)['url.full'])).toEqual(urls.slice(2));
    expect(sent.map(({traceparent}) => traceparent !== null)).toEqual([false, false, true, false]);
  });

  test.each([
    ['the default', undefined, `tenant=acme`, true],
    ['none', [], null, false],
    ['trace context only', [new W3CTraceContextPropagator()], null, true],
  ])('propagators: %s', async (_, propagators, baggage, traced) => {
    const headers: Headers[] = [];
    globalThis.fetch = (async (_url: string, init?: RequestInit) => (headers.push(new Headers(init?.headers)), new Response())) as typeof fetch;
    fakeOtel({initialized: true, propagateTraceHeaderCorsUrls: [API]});
    start({propagators});
    await context.with(propagation.setBaggage(ROOT_CONTEXT, propagation.createBaggage({tenant: {value: 'acme'}})), async () => {
      await fetch(API);
      await fetch('https://third-party.example.com');
    });
    expect(headers.map(h => h.get('baggage'))).toEqual([baggage, null]);
    expect(headers.map(h => h.has('traceparent'))).toEqual([traced, false]);
  });

  test('every React Native XMLHttpRequest is labelled, so native can tell it from its own', () => {
    Object.assign(XMLHttpRequest.prototype, {setTrackingName(name: string) { Object.assign(this, {label: name}); }});
    fakeOtel({initialized: true});
    start();
    expect(new XMLHttpRequest()).toHaveProperty('label', 'XMLHttpRequest');
  });
});

test('spanLimits and logRecordLimits cut what JS records, and native gets the dropped counts', () => {
  const {spans, records} = fakeOtel({initialized: true});
  startReactNativeSdk({
    spanLimits: {attributeCountLimit: 2, attributeValueLengthLimit: 3, eventCountLimit: 1, linkCountLimit: 1, attributePerEventCountLimit: 1, attributePerLinkCountLimit: 1},
    logRecordLimits: {attributeCountLimit: 1},
  });
  const link = {context: {traceId: '0f'.repeat(16), spanId: '0f'.repeat(8), traceFlags: 1}, attributes: {a: 1, b: 2}};
  const span = trace.getTracer('t').startSpan('s', {links: [link, link]});
  span.setAttributes({a: 'long', b: 2, c: 3}).addEvent('first').addEvent('last', {a: 1, b: 2, c: 3});
  span.end();
  logs.getLogger('t').emit({attributes: {a: 1, b: 2}});
  expect(spans[0]).toMatchObject({
    droppedAttributesCount: 2,
    droppedEventsCount: 1,
    droppedLinksCount: 1,
    attributes: [{key: 'session.id'}, {key: 'a', value: 'lon'}],
    events: [{name: 'last', attributes: [{key: 'a'}], droppedAttributesCount: 2}],
    links: [{attributes: [{key: 'a'}], droppedAttributesCount: 1}],
  });
  expect(records[0]).toMatchObject({attributes: [{key: 'a'}], droppedAttributesCount: 2});
});

test('the sampling ratios and URL lists reach native', () => {
  const {calls} = fakeOtel();
  const lists = {ignoreUrls: ['*/health'], propagateTraceHeaderCorsUrls: []};
  startReactNativeSdk({...CONFIG, session: {sampleRatio: 0.25}, traceRatio: 0, ...lists});
  expect(calls[0]).toMatchObject({sampleRatio: 0.25, traceRatio: 0, ...lists});
});

test.each([{traceRatio: 0}, {ignoreUrls: ['*']}, {propagateTraceHeaderCorsUrls: []}])(
  '%j given after a native-first init is ignored with a warning',
  config => {
    fakeOtel({initialized: true});
    startReactNativeSdk(config);
    expect(warn).toHaveBeenCalledTimes(1);
  },
);

test.each([
  [true, false, ['stale_root', 'child_of_open', 'open']],
  [false, true, ['new_root']],
])('a trace keeps the decision of the session it started in (%s, then %s)', (first, second, exported) => {
  const {spans, session} = fakeOtel({initialized: true});
  session.sampled = first;
  const tracer = startReactNativeSdk().tracerProvider.getTracer('t');
  const onChange = jest.mocked(AppState.addEventListener).mock.calls.at(-1)![1];
  const open = tracer.startSpan('open');
  Object.assign(session, {id: 's2', previousId: 's1', sampled: second});
  tracer.startSpan('stale_root').end();
  onChange('active');
  tracer.startSpan('new_root').end();
  tracer.startSpan('child_of_open', {}, trace.setSpan(ROOT_CONTEXT, open)).end();
  open.end();
  expect(spans.map(s => s.name)).toEqual(exported);
});

test('the trace ratio native returns decides JS roots', () => {
  const {spans} = fakeOtel({initialized: true, traceRatio: 0});
  startReactNativeSdk().tracerProvider.getTracer('t').startSpan('s').end();
  expect(spans).toEqual([]);
});

test('a sampler drops a span with its children', () => {
  const {spans} = fakeOtel({initialized: true});
  const sampler: Sampler = {
    shouldSample: (_context, _traceId, name) => ({decision: name === 'noise' ? SamplingDecision.NOT_RECORD : SamplingDecision.RECORD_AND_SAMPLED}),
  };
  const tracer = startReactNativeSdk({sampler}).tracerProvider.getTracer('t');
  tracer.startActiveSpan('press', press => {
    tracer.startActiveSpan('noise', noise => {
      tracer.startSpan('child').end();
      noise.end();
    });
    tracer.startSpan('save').end();
    press.end();
  });
  expect(spans.map(s => s.name)).toEqual(['save', 'press']);
});

test.each([[false, 1], [true, 0]])('a sampler cannot keep what the ratios drop (session sampled: %s, traceRatio: %s)', (sampled, traceRatio) => {
  const {spans, session} = fakeOtel({initialized: true, traceRatio});
  session.sampled = sampled;
  startReactNativeSdk({sampler: new AlwaysOnSampler()}).tracerProvider.getTracer('t').startSpan('s').end();
  expect(spans).toEqual([]);
});

describe('errors', () => {
  const start = (config?: SdkConfig) => startReactNativeSdk({...config, instrumentations: [new ErrorsInstrumentation()]});
  const logAttrs = (log: SeamLog | undefined) => Object.fromEntries(log!.attributes.map(a => [a.key, a.value]));
  const throwUncaught = (error: unknown) => ErrorUtils.getGlobalHandler()(error, true);

  test('an uncaught error is one FATAL record, flushed before the app handler runs', () => {
    Object.assign(globalThis, {__DEV__: false});
    const {records, otel} = fakeOtel({initialized: true, globals: {tier: 'pro'}});
    start();
    const error = Object.assign(new TypeError('boom'), {code: 'E_CODE'});
    throwUncaught(error);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({eventName: 'exception', severity: 21});
    expect(logAttrs(records[0])).toEqual({
      'exception.type': 'TypeError',
      'exception.message': 'boom',
      'exception.stacktrace': error.stack,
      'session.id': 's1',
      tier: 'pro',
    });
    expect(appHandler.mock.calls).toEqual([[error, true]]);
    expect(jest.mocked(otel.flushSync).mock.invocationCallOrder[0]).toBeLessThan(appHandler.mock.invocationCallOrder[0]!);
  });

  test('after shutdown an uncaught error is left to the native crash reporter', async () => {
    Object.assign(globalThis, {__DEV__: false});
    const {records, otel} = fakeOtel({initialized: true});
    await start().shutdown();
    throwUncaught(new Error('late'));
    expect(records).toEqual([]);
    expect(otel.flushSync).not.toHaveBeenCalled();
  });

  test.each([
    ['caught by an error boundary', false, 17, 0],
    ['uncaught', true, 21, 1],
  ])('a render error %s is one record', (_, isFatal, severity, flushes) => {
    Object.assign(globalThis, {__DEV__: false});
    const {records, otel} = fakeOtel({initialized: true});
    start();
    const error = Object.assign(new TypeError('render'), {isComponentError: true});
    ExceptionsManager.handleException(error, isFatal);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({eventName: 'exception', severity});
    expect(logAttrs(records[0])).toMatchObject({'exception.type': 'TypeError', 'exception.message': 'render', 'exception.stacktrace': error.stack});
    expect(otel.flushSync).toHaveBeenCalledTimes(flushes);
    expect(jest.mocked(reactNativeHandler).mock.calls).toEqual([[error, isFatal]]);
  });

  test('a caught render error thrown again outside React adds one record, not two', () => {
    const {records} = fakeOtel({initialized: true});
    start();
    const error = Object.assign(new Error('render'), {isComponentError: true});
    ExceptionsManager.handleException(error, false);
    throwUncaught(error);
    expect(records.map(r => r.severity)).toEqual([17, 21]);
  });

  test.each([[true, 1], [false, 0]])('an unhandled rejection keeps the trace it failed in; React Native warns in dev only (%s)', (dev, warnings) => {
    jest.mocked(reactNativeRejectionTracking.onUnhandled).mockClear();
    Object.assign(globalThis, {__DEV__: dev});
    const {records, otel} = fakeOtel({initialized: true});
    const span = start().tracerProvider.getTracer('t').startSpan('job');
    span.end();
    context.with(trace.setSpan(ROOT_CONTEXT, span), () => rejectionTracking.onUnhandled(1, new RangeError('late')));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({severity: 17, context: {traceId: span.spanContext().traceId, spanId: span.spanContext().spanId}});
    expect(otel.flushSync).not.toHaveBeenCalled();
    expect(reactNativeRejectionTracking.onUnhandled).toHaveBeenCalledTimes(warnings);
  });

  test.each([
    ['text', 'text'],
    [undefined, 'undefined'],
    [{status: 500}, '[object Object]'],
  ])('%p is reported by its text', (thrown, message) => {
    const {records} = fakeOtel({initialized: true});
    start();
    throwUncaught(thrown);
    expect(logAttrs(records[0])).toMatchObject({'exception.message': message});
  });

  test('sampling never drops an error', () => {
    const {records, session} = fakeOtel({initialized: true, traceRatio: 0});
    session.sampled = false;
    start().tracerProvider.getTracer('t').startActiveSpan('dropped', () => throwUncaught(new Error('boom')));
    expect(records).toHaveLength(1);
  });

  test('a filtered fatal error still tells native not to report the crash', () => {
    Object.assign(globalThis, {__DEV__: false});
    const {records, otel} = fakeOtel({initialized: true});
    start({logRecordProcessors: sdkProcessor => [new FilteringLogRecordProcessor(sdkProcessor, () => false)]});
    throwUncaught(new Error('noise'));
    expect(records).toEqual([]);
    expect(otel.flushSync).toHaveBeenCalledTimes(1);
  });

  test('the app handler runs even when reporting fails', () => {
    Object.assign(globalThis, {__DEV__: false});
    const {otel} = fakeOtel({initialized: true});
    start();
    jest.mocked(otel.flushSync).mockImplementation(() => {
      throw new Error('nitro');
    });
    throwUncaught(new Error('boom'));
    expect(appHandler).toHaveBeenCalledTimes(1);
  });

  test('without a logs url nothing is hooked', () => {
    fakeOtel({initialized: true, logs: false});
    start();
    expect(ErrorUtils.getGlobalHandler()).toBe(appHandler);
    expect(ExceptionsManager.handleException).toBe(reactNativeHandler);
    expect(rejectionTracking).toBeUndefined();
  });
});

test('markAppReady records the whole start once, as a child of the native start span', () => {
  const {spans, otel} = fakeOtel();
  startReactNativeSdk(CONFIG);
  jest.mocked(otel.getAppStart).mockReturnValueOnce(undefined);
  markAppReady();
  expect(otel.claimAppReady).not.toHaveBeenCalled();
  markAppReady();
  jest.mocked(otel.claimAppReady).mockReturnValue(false);
  markAppReady();
  const [{name, context: {traceId}, parentSpanId, start, end}] = spans as [SeamSpan];
  expect(spans).toHaveLength(1);
  expect([name, traceId, parentSpanId]).toEqual(['app.ready', '0d'.repeat(16), '0d'.repeat(8)]);
  expect(end[0]! - start[0]!).toBeGreaterThanOrEqual(1);
  jest.mocked(otel.getAppStart).mockReturnValue({startTime: Date.now()});
  expect(getAppStart()!.context).toBe(ROOT_CONTEXT);
});

test('markAppReady adds js.bundle only when React Native measured it', () => {
  const {spans} = fakeOtel();
  startReactNativeSdk(CONFIG);
  const measure = (timing: object) => {
    Object.defineProperty(performance, 'rnStartupTiming', {value: timing, configurable: true});
    markAppReady();
    return spans.splice(0).map(s => [s.name, s.parentSpanId]);
  };
  expect(measure({executeJavaScriptBundleEntryPointStart: undefined, endTime: undefined})).toEqual([['app.ready', '0d'.repeat(8)]]);
  expect(measure({executeJavaScriptBundleEntryPointStart: 5, endTime: 9})).toEqual([
    ['js.bundle', expect.not.stringMatching('0d'.repeat(8))],
    ['app.ready', '0d'.repeat(8)],
  ]);
  delete (performance as {rnStartupTiming?: object}).rnStartupTiming;
});

test('getAppStart is undefined when nobody waited for the start', () => {
  const {otel} = fakeOtel();
  startReactNativeSdk(CONFIG);
  jest.mocked(otel.getAppStart).mockReturnValue({startTime: Date.now() - 61_000});
  expect(getAppStart()).toBeUndefined();
  jest.mocked(otel.getAppStart).mockReturnValue(undefined);
  expect(getAppStart()).toBeUndefined();
});
