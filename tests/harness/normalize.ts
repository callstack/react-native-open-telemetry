import type {OtlpJson} from './otlpJson';

const canon = (x: any) =>
  JSON.stringify(
    x && x.attributes
      ? {...x, attributes: [...x.attributes].sort((a: any, b: any) => cmp(a.key, b.key))}
      : x,
  );
const eq = (a: any, b: any) => canon(a) === canon(b);
const cmp = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0);
const by = (f: (x: any) => any[]) => (a: any, b: any) => {
  const [x, y] = [f(a), f(b)];
  for (let i = 0; i < x.length; i++) {
    const c = cmp(x[i], y[i]);
    if (c) return c;
  }
  return 0;
};
const nano = (x: any) => BigInt(x.timeUnixNano ?? 0);

function sortSpan(s: any) {
  const o = {...s};
  if (o.attributes) o.attributes = [...o.attributes].sort(by(a => [a.key]));
  if (o.events)
    o.events = o.events
      .map((e: any) =>
        e.attributes
          ? {...e, attributes: [...e.attributes].sort(by(a => [a.key]))}
          : e,
      )
      .sort((a: any, b: any) => cmp(nano(a), nano(b)) || cmp(a.name, b.name));
  if (o.links)
    o.links = o.links
      .map((l: any) =>
        l.attributes
          ? {...l, attributes: [...l.attributes].sort(by(a => [a.key]))}
          : l,
      )
      .sort(by(l => [l.spanId]));
  return o;
}

const HTTP_PINS: Record<string, (v: any) => any> = {
  'url.full': v => ({stringValue: v.stringValue.replace(/^https?:\/\/[^/]+/, 'http://server')}),
  'server.address': () => ({stringValue: 'server'}),
  'server.port': () => ({intValue: '80'}),
};

function pinHttpSpan(s: any) {
  if (!s.attributes?.some((a: any) => a.key === 'url.full')) return s;
  return {
    ...s,
    startTimeUnixNano: '0',
    endTimeUnixNano: '0',
    attributes: s.attributes.map((a: any) => ({...a, value: HTTP_PINS[a.key]?.(a.value) ?? a.value})),
  };
}

const pinScope = (scope: any) => {
  if (SESSION_SCOPES.includes(scope?.name)) return {name: SESSION_EVENTS};
  return scope?.name ? {...scope, name: scope.name.replace(/(browser-instrumentation)\/(xhr|fetch)$/, '$1')} : scope;
};

const PLATFORM_ATTRIBUTES = [
  'browser.brands', 'browser.language', 'browser.mobile', 'browser.platform', 'user_agent.original',
  'android.os.api_level', 'device.manufacturer', 'device.model.identifier', 'os.name', 'os.type', 'os.version',
  'telemetry.distro.name', 'telemetry.distro.version', 'telemetry.sdk.language', 'telemetry.sdk.name', 'telemetry.sdk.version',
];

const EXAMPLE_APP_VERSION = '1.0';

const isDetected = ({key, value}: any) =>
  PLATFORM_ATTRIBUTES.includes(key) || (key === 'service.version' && value.stringValue === EXAMPLE_APP_VERSION);

const withoutDetected = (resource: any) =>
  resource?.attributes ? {...resource, attributes: resource.attributes.filter((a: any) => !isDetected(a))} : resource;

export const LIFECYCLE_EVENTS = 'react-native-open-telemetry/lifecycle';
export const START_SPANS = 'io.opentelemetry.lifecycle';
export const LIVE_CLOCK = 'verify/live-clock';
export const APP_START = 'react-native-open-telemetry/app-start';
const SESSION_EVENTS = 'session';
export const SESSION_SCOPES = ['otel.session', 'io.opentelemetry.sessions', 'react-native-open-telemetry/session'];
const AUTOMATIC_SCOPES = [LIFECYCLE_EVENTS, START_SPANS, ...SESSION_SCOPES];

const MS_PRECISION_SPAN = 'js.bundle';

const LIVE_CLOCK_MIN_NANOS: Record<string, bigint> = {
  'react-native-open-telemetry/navigation': 1n,
  'react-native-open-telemetry/render': 1n,
  'react-native-open-telemetry/user-action': 500_000_000n,
  [APP_START]: 1n,
  [START_SPANS]: 1n,
  [LIVE_CLOCK]: 1n,
};

const pinException = (e: any, i: number) => ({
  ...e,
  timeUnixNano: String(i),
  attributes: e.attributes.map((a: any) => (a.key === 'exception.stacktrace' ? {...a, value: {stringValue: 'stack'}} : a)),
});

const pinLiveClock = (scope = '') => (s: any) => {
  const minNanos = LIVE_CLOCK_MIN_NANOS[scope];
  if (!minNanos) return s;
  const lasted = s.name === MS_PRECISION_SPAN || BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano) >= minNanos;
  return {
    ...s,
    startTimeUnixNano: '0',
    endTimeUnixNano: lasted ? '1000' : '0',
    ...(scope === LIVE_CLOCK && s.events ? {events: s.events.map(pinException)} : {}),
  };
};

const pinStart = (scope = '') => (s: any) =>
  scope !== START_SPANS
    ? s
    : {
        ...s,
        attributes: s.attributes.map((a: any) =>
          /^app\.(start|resume)\.(?!outcome$)/.test(a.key) ? {...a, value: {stringValue: 'measured'}} : a,
        ),
        ...(s.events ? {events: s.events.map((e: any, i: number) => ({...e, timeUnixNano: String(i)}))} : {}),
      };

const pinClock = (time: string | undefined) => (Number(time) > 0 ? 'now' : time);

const MAIN_THREAD_IMAGE = /\nBinary Images:\n[^]*\bUIKitCore \S+ +<[0-9a-f]{32}>/;

const NATIVE_FRAME = /fault addr -{8}\n[^]*\n +#\d+ pc [0-9a-f]{16} {2}\S+libTestNative\.so .*\(BuildId: [0-9a-f]+\)/;

const ANDROID_MAIN_THREAD = /^"main" (?:.|\n(?!"))* at java\.lang\.Thread\.sleep\((?:.|\n(?!"))* at com\.android\.internal\.os\.ZygoteInit\.main\((?:.|\n(?!"))*$/;

const STACKS: [RegExp, string][] = [
  [MAIN_THREAD_IMAGE, 'stack with binary images'],
  [NATIVE_FRAME, 'stack with build IDs'],
  [ANDROID_MAIN_THREAD, 'stack of the main thread'],
];

const pinStack = (stack: string) => STACKS.find(([shape]) => shape.test(stack))?.[1] ?? 'stack';

const measured = () => ({stringValue: 'measured'});

const LOG_PINS: Record<string, (v: any) => any> = {
  'battery.percent': measured,
  'heap.free': measured,
  'process.pid': measured,
  'storage.free': measured,
  'exception.stacktrace': v => (v.stringValue ? {stringValue: pinStack(v.stringValue)} : v),
  'exception.message': v => (v.stringValue ? {stringValue: v.stringValue.replace(/ at \S+ \+ \d+$/, ' at app + offset').replace(/^(Input dispatching timed out) \(.*/, '$1')} : v),
};

const pinLog = (scope?: string) => (r: any) => ({
  ...r,
  timeUnixNano: scope === SESSION_EVENTS ? undefined : pinClock(r.timeUnixNano),
  observedTimeUnixNano: pinClock(r.observedTimeUnixNano),
  attributes: r.attributes
    ?.map((a: any) => ({...a, value: LOG_PINS[a.key]?.(a.value) ?? a.value}))
    .sort(by(a => [a.key])),
});

const byAttributes = by(p => [JSON.stringify(p.attributes ?? [])]);

const pinPoint = (p: any) => ({
  ...p,
  startTimeUnixNano: pinClock(p.startTimeUnixNano),
  timeUnixNano: pinClock(p.timeUnixNano),
  ...(p.attributes ? {attributes: [...p.attributes].sort(by(a => [a.key]))} : {}),
});

const DELTA = 1;

const latestPerSeries = (points: any[]) => {
  const seriesOf = (p: any) => canon({attributes: p.attributes ?? [], start: p.startTimeUnixNano});
  return points.filter(p => !points.some(other => seriesOf(other) === seriesOf(p) && nano(other) > nano(p)));
};

const mergeCopies = (metrics: any[]) => {
  const merged = new Map<string, any>();
  for (const metric of metrics) {
    const id = JSON.stringify(metric, (key, value) => (key === 'dataPoints' ? undefined : value));
    const first = merged.get(id);
    if (!first) merged.set(id, structuredClone(metric));
    else for (const key in metric) first[key].dataPoints?.push(...metric[key].dataPoints);
  }
  return [...merged.values()];
};

const tidyMetric = (metric: any) =>
  Object.fromEntries(
    Object.entries<any>(metric).map(([key, value]) => [
      key,
      value?.dataPoints ? {...value, dataPoints: (value.aggregationTemporality === DELTA ? value.dataPoints : latestPerSeries(value.dataPoints)).map(pinPoint).sort(byAttributes)} : value,
    ]),
  );

const SPANS = {
  resources: 'resourceSpans',
  scopes: 'scopeSpans',
  items: 'spans',
  tidy: (spans: any[], scope?: string) =>
    spans.map(pinStart(scope)).map(pinLiveClock(scope)).map(pinHttpSpan).map(sortSpan).sort(by(x => [x.spanId])),
} as const;
const LOGS = {
  resources: 'resourceLogs',
  scopes: 'scopeLogs',
  items: 'logRecords',
  tidy: (logs: any[], scope?: string) => [...logs].sort(by(x => [nano(x)])).map(pinLog(scope)),
} as const;

const METRICS = {
  resources: 'resourceMetrics',
  scopes: 'scopeMetrics',
  items: 'metrics',
  tidy: (metrics: any[]) => mergeCopies(metrics).map(tidyMetric).sort(by(x => [x.name])),
} as const;

export function withoutAutomatic(request: OtlpJson, automaticScopes: string[]): OtlpJson | undefined {
  const hidden = AUTOMATIC_SCOPES.filter(scope => !automaticScopes.includes(scope));
  const shown: OtlpJson = {};
  for (const {resources, scopes} of [SPANS, LOGS, METRICS]) {
    const kept = request[resources]
      ?.map((r: any) => ({...r, [scopes]: r[scopes].filter((s: any) => !hidden.includes(s.scope?.name))}))
      .filter((r: any) => r[scopes].length);
    if (kept?.length) shown[resources] = kept;
  }
  return Object.keys(shown).length ? shown : undefined;
}

export function normalize(requests: OtlpJson[]): OtlpJson {
  const resourceLogs = merge(requests, LOGS);
  const resourceMetrics = merge(requests, METRICS);
  for (const r of resourceLogs) r.scopeLogs.sort(by(s => [s.scope.name]));
  for (const r of resourceMetrics) r.scopeMetrics.sort(by(s => [s.scope.name]));
  return {
    resourceSpans: merge(requests, SPANS),
    ...(resourceLogs.length ? {resourceLogs} : {}),
    ...(resourceMetrics.length ? {resourceMetrics} : {}),
  };
}

function merge(requests: OtlpJson[], signal: typeof SPANS | typeof LOGS | typeof METRICS): any[] {
  const {scopes, items} = signal;
  const resources: any[] = [];
  for (const req of requests)
    for (const rs of req[signal.resources] ?? []) {
      const resource = withoutDetected(rs.resource);
      let r = resources.find(
        x => eq(x.resource, resource) && x.schemaUrl === rs.schemaUrl,
      );
      if (!r) resources.push((r = {...rs, resource, [scopes]: []}));
      for (const raw of rs[scopes] ?? []) {
        const ss = {...raw, scope: pinScope(raw.scope)};
        let s = r[scopes].find(
          (x: any) => eq(x.scope, ss.scope) && x.schemaUrl === ss.schemaUrl,
        );
        if (!s) r[scopes].push((s = {...ss, [items]: []}));
        s[items].push(...(ss[items] ?? []));
      }
    }
  for (const r of resources) {
    if (r.resource?.attributes)
      r.resource = {
        ...r.resource,
        attributes: [...r.resource.attributes].sort(by(a => [a.key])),
      };
    for (const s of r[scopes]) {
      if (s.scope?.attributes)
        s.scope = {
          ...s.scope,
          attributes: [...s.scope.attributes].sort(by(a => [a.key])),
        };
      s[items] = signal.tidy(s[items], s.scope?.name);
    }
  }
  return resources;
}
