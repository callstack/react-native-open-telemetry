import {context, metrics, propagation, ROOT_CONTEXT, trace, type ProxyTracerProvider} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';
import {defaultResource} from '@opentelemetry/resources';
import {AlwaysOffSampler, InMemorySpanExporter, SimpleSpanProcessor} from '@opentelemetry/sdk-trace';
import {MARKER} from '../context/patch';
import {ErrorsInstrumentation} from '../errors/ErrorsInstrumentation.web';
import {NetworkInstrumentation} from '../network/NetworkInstrumentation';
import {contextManager} from '../setup';
import pkg from '../../package.json';
import type {getAppStart} from './appStart.web';
import {SessionInstrumentation} from '../session/SessionInstrumentation.web';
import {FilteringLogRecordProcessor} from './FilteringLogRecordProcessor';
import {webSession} from './session';
import {stampProcessor} from './stampProcessor';
import {startReactNativeSdk} from './start.web';

const CONFIG = {serviceName: 'shop', exportConfig: {traces: {url: 'https://c.example.com:4318/v1/traces'}, headers: {'x-api-key': 'k'}}};

(globalThis as any).TextEncoder ??= require('util').TextEncoder;

jest.mock('@opentelemetry/exporter-trace-otlp-proto', () =>
  jest.requireActual(require.resolve('@opentelemetry/exporter-trace-otlp-proto').replace(/index\.cjs$/, 'platform/browser/index.cjs')),
);

jest.mock('@opentelemetry/exporter-logs-otlp-proto', () =>
  jest.requireActual(require.resolve('@opentelemetry/exporter-logs-otlp-proto').replace(/index\.cjs$/, 'platform/browser/index.cjs')),
);

jest.mock('@opentelemetry/exporter-metrics-otlp-proto', () =>
  jest.requireActual(require.resolve('@opentelemetry/exporter-metrics-otlp-proto').replace(/index\.cjs$/, 'platform/browser/index.cjs')),
);

let err: jest.SpyInstance;
let warn: jest.SpyInstance;
let fetchMock: jest.Mock;
beforeEach(() => {
  const marker = (globalThis as any)[MARKER];
  delete marker.handle;
  delete marker.warned;
  trace.disable();
  propagation.disable();
  metrics.disable();
  delete process.env.OTEL_TEST_MODE;
  fetchMock = jest.fn(async () => ({ok: true, status: 200, headers: {get: () => null}, text: async () => ''}));
  (globalThis as any).fetch = fetchMock;
  err = jest.spyOn(console, 'error').mockImplementation(() => {});
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const isNoop = (h: ReturnType<typeof startReactNativeSdk>) =>
  !h.tracerProvider.getTracer('t').startSpan('s').isRecording();

test('our context manager is the global one after start', () => {
  startReactNativeSdk(CONFIG);
  const ctx = ROOT_CONTEXT.setValue(Symbol('k'), 1);
  expect(context.with(ctx, () => contextManager.active())).toBe(ctx);
  expect(err).not.toHaveBeenCalled();
});

test('exports to the url as given, with the headers', async () => {
  const h = startReactNativeSdk(CONFIG);
  h.tracerProvider.getTracer('t').startSpan('s').end();
  await h.forceFlush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [sent, init] = fetchMock.mock.calls[0];
  expect(sent).toBe(CONFIG.exportConfig.traces.url);
  expect(init.headers).toMatchObject({'x-api-key': 'k', 'Content-Type': 'application/x-protobuf'});
  await h.shutdown();
});

test('with only a logs url, errors are exported and spans are not', async () => {
  const listeners: Record<string, (event: unknown) => void> = {};
  Object.assign(globalThis, {window: {addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener)}});
  const url = 'https://c.example.com:4318/v1/logs';
  const h = startReactNativeSdk({serviceName: 'shop', exportConfig: {logs: {url, headers: {'x-api-key': 'k'}}}, traceRatio: 0, instrumentations: [new ErrorsInstrumentation()]});
  h.tracerProvider.getTracer('t').startSpan('s').end();
  listeners.error!({error: new TypeError('boom')});
  await h.forceFlush();
  delete (globalThis as any).window;
  expect(fetchMock.mock.calls.map(([sent]) => sent)).toEqual([url]);
  expect(fetchMock.mock.calls[0][1].headers).toMatchObject({'x-api-key': 'k'});
});

test('metrics are exported to their url with their headers when the page is hidden', async () => {
  const page = fakeBrowser();
  const url = 'https://c.example.com:4318/v1/metrics';
  const h = startReactNativeSdk({serviceName: 'shop', exportConfig: {headers: {'x-api-key': 'k'}, metrics: {url, headers: {'x-dataset': 'm'}}}});
  metrics.getMeter('cart').createCounter('adds').add(1);
  page.setVisibility('hidden');
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(fetchMock.mock.calls.map(([sent]) => sent)).toEqual([url]);
  expect(fetchMock.mock.calls[0][1].headers).toMatchObject({'x-api-key': 'k', 'x-dataset': 'm'});
  await h.shutdown();
  delete (globalThis as any).document;
  delete (globalThis as any).localStorage;
});

test('an export is given up after timeoutMillis, the value of the signal first', async () => {
  jest.useFakeTimers();
  const abortedAfter: Record<string, number> = {};
  const start = Date.now();
  fetchMock.mockImplementation((url: string, {signal}: RequestInit) =>
    new Promise((_, reject) => signal!.addEventListener('abort', () => {
      abortedAfter[url] ??= Date.now() - start;
      reject(signal!.reason);
    })),
  );
  const h = startReactNativeSdk({
    serviceName: 'shop',
    exportConfig: {timeoutMillis: 3_000, traces: {url: 'https://c.example.com/v1/traces'}, logs: {url: 'https://c.example.com/v1/logs', timeoutMillis: 1_000}},
  });
  h.tracerProvider.getTracer('t').startSpan('s').end();
  h.loggerProvider.getLogger('t').emit({body: 'log'});
  h.forceFlush().catch(() => {});
  await jest.advanceTimersByTimeAsync(4_000);
  jest.useRealTimers();
  expect(abortedAfter).toEqual({'https://c.example.com/v1/traces': 3_000, 'https://c.example.com/v1/logs': 1_000});
});

test('instrumentations send spans and logs through this SDK', async () => {
  class Pings extends InstrumentationBase {
    protected override _onEnable() {
      this.tracer.startSpan('span').end();
      this.logger.emit({body: 'log'});
    }
  }
  const h = startReactNativeSdk({
    serviceName: 'shop',
    exportConfig: {traces: {url: 'https://c.example.com/v1/traces'}, logs: {url: 'https://c.example.com/v1/logs'}},
    instrumentations: [new Pings('pings', '', {})],
  });
  await h.forceFlush();
  expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual(['https://c.example.com/v1/logs', 'https://c.example.com/v1/traces']);
});

test('user log record processors and views change what is exported', async () => {
  const h = startReactNativeSdk({
    serviceName: 'shop',
    exportConfig: {logs: {url: 'https://c.example.com/v1/logs'}, metrics: {url: 'https://c.example.com/v1/metrics'}},
    logRecordProcessors: [stampProcessor(() => ({tagged: true}))],
    views: [{instrumentName: 'adds', name: 'renamed'}],
  });
  h.loggerProvider.getLogger('t').emit({body: 'log'});
  h.meterProvider.getMeter('t').createCounter('adds').add(1);
  await h.forceFlush();
  const sent = (signal: string) => String.fromCharCode(...fetchMock.mock.calls.find(([url]) => url.endsWith(signal))![1].body);
  expect(sent('logs')).toContain('tagged');
  expect(sent('metrics')).toContain('renamed');
  await h.shutdown();
});

test('a filtered log record is not exported, and the others are flushed', async () => {
  const h = startReactNativeSdk({
    serviceName: 'shop',
    exportConfig: {logs: {url: 'https://c.example.com/v1/logs'}},
    logRecordProcessors: sdkProcessor => [new FilteringLogRecordProcessor(sdkProcessor, ({body}) => body !== 'noise')],
  });
  for (const body of ['noise', 'kept']) h.loggerProvider.getLogger('t').emit({body});
  await h.forceFlush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const sent = String.fromCharCode(...fetchMock.mock.calls[0][1].body);
  expect(sent).toContain('kept');
  expect(sent).not.toContain('noise');
});

test('missing exportConfig returns a no-op handle', () => {
  const h = startReactNativeSdk({serviceName: 'shop'});
  expect(isNoop(h)).toBe(true);
  expect(err).toHaveBeenCalledTimes(1);
  expect(startReactNativeSdk({serviceName: 'shop'})).toBe(h);
  expect(err).toHaveBeenCalledTimes(1);
});

test.each(['not a url', 'ftp://c.example.com', 'collector:4318'])('invalid url %s: one error and a no-op handle', url => {
  const h = startReactNativeSdk({...CONFIG, exportConfig: {traces: {url}}});
  expect(isNoop(h)).toBe(true);
  expect(err).toHaveBeenCalledTimes(1);
  expect(String(err.mock.calls[0])).toMatch(/invalid export url/);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('second call returns the first handle with one warning', () => {
  const h = startReactNativeSdk(CONFIG);
  expect(startReactNativeSdk(CONFIG)).toBe(h);
  expect(startReactNativeSdk(CONFIG)).toBe(h);
  expect(warn).toHaveBeenCalledTimes(1);
});

test('resource, user processors and the global provider', () => {
  const exporter = new InMemorySpanExporter();
  const h = startReactNativeSdk({
    ...CONFIG,
    serviceVersion: '1.2.3',
    resourceAttributes: {'deployment.environment.name': 'prod'},
    spanProcessors: [new SimpleSpanProcessor({exporter})],
  });
  expect((trace.getTracerProvider() as ProxyTracerProvider).getDelegate()).toBe(h.tracerProvider);
  trace.getTracer('t').startSpan('s').end();
  const span = exporter.getFinishedSpans()[0]!;
  expect(span.resource.attributes).toEqual({
    ...defaultResource().attributes,
    'deployment.environment.name': 'prod',
    'service.name': 'shop',
    'service.version': '1.2.3',
    'telemetry.distro.name': 'react-native-open-telemetry',
    'telemetry.distro.version': pkg.version,
  });
});

test('the resource says which browser it came from, and the app can change it', () => {
  const userAgentData = {platform: 'macOS', mobile: false, brands: [{brand: 'Chromium', version: '150'}]};
  jest.replaceProperty(globalThis, 'navigator', {userAgent: 'Mozilla/5.0', language: 'en-US', userAgentData} as any);
  Object.assign(globalThis, {window: {}, document: {addEventListener: () => {}}});
  try {
    const exporter = new InMemorySpanExporter();
    const h = startReactNativeSdk({
      ...CONFIG,
      resourceAttributes: {'user_agent.original': 'redacted'},
      spanProcessors: [new SimpleSpanProcessor({exporter})],
    });
    h.tracerProvider.getTracer('t').startSpan('s').end();
    expect(exporter.getFinishedSpans()[0]!.resource.attributes).toMatchObject({
      'browser.platform': 'macOS',
      'browser.brands': ['Chromium 150'],
      'browser.mobile': false,
      'browser.language': 'en-US',
      'user_agent.original': 'redacted',
    });
  } finally {
    delete (globalThis as any).window;
    delete (globalThis as any).document;
  }
});

test('test mode: 0a ids', () => {
  process.env.OTEL_TEST_MODE = '1';
  const exporter = new InMemorySpanExporter();
  const h = startReactNativeSdk({...CONFIG, spanProcessors: [new SimpleSpanProcessor({exporter})]});
  h.tracerProvider.getTracer('t').startSpan('s').end();
  const span = exporter.getFinishedSpans()[0]!;
  expect(span.spanContext().traceId).toBe('0a' + '1'.padStart(30, '0'));
  expect(span.spanContext().spanId).toBe('0a' + '1'.padStart(14, '0'));
});

function fakeBrowser() {
  const store = new Map<string, string>();
  const listeners: (() => void)[] = [];
  const page = {
    visibilityState: 'visible',
    addEventListener: (_: string, l: () => void) => listeners.push(l),
    setVisibility(state: 'visible' | 'hidden') {
      page.visibilityState = state;
      listeners.forEach(l => l());
    },
  };
  (globalThis as any).document = page;
  (globalThis as any).localStorage = {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k)};
  return page;
}

test('shutdown() sends what was queued, then stops: no spans, metrics, traceparent or stored session', async () => {
  fakeBrowser();
  const url = 'https://c.example.com/v1/';
  const h = startReactNativeSdk({serviceName: 'shop', propagateTraceHeaderCorsUrls: ['https://api.example.com/*'], instrumentations: [new NetworkInstrumentation()],
    exportConfig: {traces: {url: url + 'traces'}, logs: {url: url + 'logs'}, metrics: {url: url + 'metrics'}}});
  const adds = metrics.getMeter('cart').createCounter('adds');
  h.tracerProvider.getTracer('t').startSpan('queued').end();
  h.loggerProvider.getLogger('t').emit({body: 'queued'});
  adds.add(1);
  const off = h.shutdown();
  await fetch('https://api.example.com/orders');
  await off;
  expect(fetchMock.mock.calls.map(([sent]) => String(sent)).sort()).toEqual(['https://api.example.com/orders', url + 'logs', url + 'metrics', url + 'traces']);
  const own = fetchMock.mock.calls.find(([sent]) => String(sent).includes('orders'))!;
  expect(new Headers(own[1]?.headers).has('traceparent')).toBe(false);
  fetchMock.mockClear();
  h.tracerProvider.getTracer('t').startSpan('after').end();
  h.loggerProvider.getLogger('t').emit({body: 'after'});
  adds.add(1);
  await h.forceFlush();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(localStorage.getItem('otel.session')).toBeNull();
});

describe('web session', () => {
  let now: jest.SpyInstance;
  let n: number;
  const newId = () => `s${++n}`;
  beforeEach(() => {
    n = 0;
    now = jest.spyOn(Date, 'now').mockReturnValue(0);
  });
  afterEach(() => {
    delete (globalThis as any).document;
    delete (globalThis as any).localStorage;
  });

  test('a reload keeps the stored session until its max lifetime, then links the next one', () => {
    fakeBrowser();
    expect(webSession(100, 1_000, 1, newId).current()).toMatchObject({id: 's1'});
    now.mockReturnValue(999);
    const {current: afterReload} = webSession(100, 1_000, 1, newId);
    expect(afterReload()).toMatchObject({id: 's1'});
    now.mockReturnValue(1_000);
    expect(afterReload()).toMatchObject({id: 's2', previousId: 's1'});
  });

  test('hidden for the background inactivity timeout rotates; a shorter hide does not', () => {
    const page = fakeBrowser();
    const {current} = webSession(100, 10_000, 1, newId);
    page.setVisibility('hidden');
    now.mockReturnValue(99);
    page.setVisibility('visible');
    expect(current()).toMatchObject({id: 's1'});
    page.setVisibility('hidden');
    now.mockReturnValue(199);
    page.setVisibility('visible');
    now.mockReturnValue(5_000);
    expect(current()).toMatchObject({id: 's2', previousId: 's1'});
  });

  test('a stored session left hidden past the timeout is not resumed on the next load', () => {
    const page = fakeBrowser();
    webSession(100, 10_000, 1, newId).current();
    page.setVisibility('hidden');
    now.mockReturnValue(100);
    page.visibilityState = 'visible';
    expect(webSession(100, 10_000, 1, newId).current()).toMatchObject({id: 's2', previousId: 's1'});
  });

  test('a tab that was hidden goes on with the session that another tab kept alive', () => {
    const page = fakeBrowser();
    const hiddenTab = webSession(100, 10_000, 1, newId);
    page.setVisibility('hidden');
    page.visibilityState = 'visible';
    const otherTab = webSession(100, 10_000, 1, newId);
    now.mockReturnValue(5_000);
    expect(hiddenTab.current()).toMatchObject({id: 's1'});
    now.mockReturnValue(10_000);
    expect(otherTab.current()).toMatchObject({id: 's2', previousId: 's1'});
    expect(hiddenTab.current()).toMatchObject({id: 's2', previousId: 's1'});
  });

  test('the sampling decision is drawn once per session and survives a reload', () => {
    fakeBrowser();
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.4);
    expect(webSession(100, 1_000, 0.5, newId).current()).toMatchObject({id: 's1', sampled: true});
    random.mockReturnValue(0.6);
    const {current: afterReload} = webSession(100, 1_000, 0.5, newId);
    expect(afterReload()).toMatchObject({id: 's1', sampled: true});
    now.mockReturnValue(1_000);
    expect(afterReload()).toMatchObject({id: 's2', sampled: false});
  });

  test('SessionInstrumentation: a new session starts once, a replaced one ends first, a reload sends nothing, a closed page has no end', () => {
    fakeBrowser();
    const sent: [string | undefined, unknown][] = [];
    let instrumentation: SessionInstrumentation | undefined;
    const loadPage = () => {
      instrumentation?.disable();
      instrumentation = new SessionInstrumentation();
      delete (globalThis as any)[MARKER].handle;
      return startReactNativeSdk({
        serviceName: 'shop',
        exportConfig: {logs: {url: 'https://c.example.com/v1/logs'}},
        session: {maxLifetime: 1_000},
        instrumentations: [instrumentation],
        logRecordProcessors: [{onEmit: ({eventName, attributes}) => sent.push([eventName, attributes]), forceFlush: async () => {}, shutdown: async () => {}}],
      });
    };
    const h = loadPage();
    const first = JSON.parse(localStorage.getItem('otel.session')!).id;
    expect(sent).toEqual([['session.start', {'session.id': first}]]);
    now.mockReturnValue(1_000);
    h.loggerProvider.getLogger('t').emit({body: 'app log'});
    const second = {'session.id': JSON.parse(localStorage.getItem('otel.session')!).id, 'session.previous_id': first};
    const all = [['session.start', {'session.id': first}], ['session.end', {'session.id': first}], ['session.start', second], [undefined, second]];
    expect(sent).toEqual(all);
    loadPage();
    expect(sent).toEqual(all);
    now.mockReturnValue(2_000);
    loadPage();
    expect(sent.slice(all.length)).toEqual([['session.start', {'session.id': expect.any(String), 'session.previous_id': second['session.id']}]]);
  });

  test('works without localStorage or document', () => {
    const {current} = webSession(100, 1_000, 1, newId);
    expect(current()).toMatchObject({id: 's1'});
    now.mockReturnValue(1_000);
    expect(current()).toMatchObject({id: 's2', previousId: 's1'});
  });
});

test('session ids are uppercase v4 UUIDs, as on Android and iOS', () => {
  const exporter = new InMemorySpanExporter();
  const h = startReactNativeSdk({...CONFIG, spanProcessors: [new SimpleSpanProcessor({exporter})]});
  h.tracerProvider.getTracer('t').startSpan('s').end();
  expect(exporter.getFinishedSpans()[0]!.attributes['session.id']).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-A[0-9A-F]{3}-[0-9A-F]{12}$/);
});

test('fetch: one client span per request, none for our own exports', async () => {
  const exporter = new InMemorySpanExporter();
  const h = startReactNativeSdk({...CONFIG, spanProcessors: [new SimpleSpanProcessor({exporter})], instrumentations: [new NetworkInstrumentation()]});
  await fetch('https://api.example.com/orders');
  await h.forceFlush();
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['https://api.example.com/orders', CONFIG.exportConfig.traces.url]);
  expect(exporter.getFinishedSpans().map(s => s.attributes['url.full'])).toEqual(['https://api.example.com/orders']);
});

test('ignored URLs get no span; only propagation targets get a traceparent', async () => {
  const h = startReactNativeSdk({
    ...CONFIG,
    ignoreUrls: ['https://ads.example.com/*'],
    propagateTraceHeaderCorsUrls: ['https://api.example.com/*'],
    instrumentations: [new NetworkInstrumentation()],
  });
  const exported = jest.spyOn(h.tracerProvider.getTracer('t').constructor.prototype, 'startSpan');
  for (const host of ['ads', 'api', 'cdn']) await fetch(`https://${host}.example.com/a`);
  expect(exported).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).has('traceparent'))).toEqual([false, true, false]);
  await h.shutdown();
});

test.each([{session: {sampleRatio: 0}}, {traceRatio: 0}, {sampler: new AlwaysOffSampler()}])('%j exports nothing', sampling => {
  const exporter = new InMemorySpanExporter();
  const h = startReactNativeSdk({...CONFIG, ...sampling, spanProcessors: [new SimpleSpanProcessor({exporter})]});
  h.tracerProvider.getTracer('t').startSpan('s').end();
  expect(exporter.getFinishedSpans()).toEqual([]);
  expect(err).not.toHaveBeenCalled();
});

test.each([NaN, -0.1, 1.5])('invalid traceRatio %s: one error and a no-op handle', traceRatio => {
  expect(isNoop(startReactNativeSdk({...CONFIG, traceRatio}))).toBe(true);
  expect(err).toHaveBeenCalledTimes(1);
  expect(String(err.mock.calls[0])).toMatch(/invalid traceRatio/);
});

test('markAppReady waits for the SDK, then records the page load once', () => {
  const exporter = new InMemorySpanExporter();
  let start = startReactNativeSdk;
  let markAppReady = () => {};
  jest.isolateModules(() => {
    start = require('./start.web').startReactNativeSdk;
    markAppReady = require('./appStart.web').markAppReady;
  });
  markAppReady();
  start({...CONFIG, spanProcessors: [new SimpleSpanProcessor({exporter})]});
  markAppReady();
  markAppReady();
  const [ready, ...rest] = exporter.getFinishedSpans();
  expect(rest).toEqual([]);
  expect([ready!.name, ready!.startTime[0]]).toEqual(['app.ready', Math.floor(performance.timeOrigin / 1000)]);
});

test('getAppStart is the page load, unless the page was ever hidden or loaded long ago', () => {
  let changed = () => {};
  const page = ((globalThis as any).document = {
    visibilityState: 'visible',
    addEventListener: (_: string, listener: () => void) => (changed = listener),
  });
  const load = (): typeof getAppStart => {
    let loaded: any;
    jest.isolateModules(() => (loaded = require('./appStart.web')));
    expect(loaded.getAppStart()).toBeUndefined();
    loaded.attachAppStart();
    return loaded.getAppStart;
  };
  const show = (visibilityState: string) => {
    page.visibilityState = visibilityState;
    changed();
  };
  const opened = load();
  expect(opened()!.startTime).toBe(performance.timeOrigin);
  jest.spyOn(Date, 'now').mockReturnValueOnce(performance.timeOrigin + 61_000);
  expect(opened()).toBeUndefined();
  show('hidden');
  show('visible');
  expect(opened()).toBeUndefined();
  page.visibilityState = 'hidden';
  const openedInBackground = load();
  show('visible');
  expect(openedInBackground()).toBeUndefined();
  delete (globalThis as any).document;
});
