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

const pinHttpScope = (scope: any) =>
  scope?.name ? {...scope, name: scope.name.replace(/(browser-instrumentation)\/(xhr|fetch)$/, '$1')} : scope;

const LIVE_CLOCK_MIN_NANOS: Record<string, bigint> = {
  'react-native-open-telemetry/navigation': 1n,
  'react-native-open-telemetry/user-action': 500_000_000n,
};

const pinLiveClock = (scope = '') => (s: any) => {
  const minNanos = LIVE_CLOCK_MIN_NANOS[scope];
  if (!minNanos) return s;
  const lasted = BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano) >= minNanos;
  return {...s, startTimeUnixNano: '0', endTimeUnixNano: lasted ? '1000' : '0'};
};

const pinClock = (time: string | undefined) => (Number(time) > 0 ? 'now' : time);

const MAIN_THREAD_IMAGE = /\nBinary Images:\n[^]*\bUIKitCore \S+ +<[0-9a-f]{32}>/;

const LOG_PINS: Record<string, (v: any) => any> = {
  'exception.stacktrace': v => (v.stringValue ? {stringValue: MAIN_THREAD_IMAGE.test(v.stringValue) ? 'stack with binary images' : 'stack'} : v),
  'exception.message': v => (v.stringValue ? {stringValue: v.stringValue.replace(/ at \S+ \+ \d+$/, ' at app + offset')} : v),
};

const pinLog = (r: any) => ({
  ...r,
  timeUnixNano: pinClock(r.timeUnixNano),
  observedTimeUnixNano: pinClock(r.observedTimeUnixNano),
  attributes: r.attributes
    ?.map((a: any) => ({...a, value: LOG_PINS[a.key]?.(a.value) ?? a.value}))
    .sort(by(a => [a.key])),
});

const SPANS = {
  resources: 'resourceSpans',
  scopes: 'scopeSpans',
  items: 'spans',
  tidy: (spans: any[], scope?: string) =>
    spans.map(pinLiveClock(scope)).map(pinHttpSpan).map(sortSpan).sort(by(x => [x.spanId])),
} as const;
const LOGS = {
  resources: 'resourceLogs',
  scopes: 'scopeLogs',
  items: 'logRecords',
  tidy: (logs: any[]) => [...logs].sort(by(x => [nano(x)])).map(pinLog),
} as const;

export function normalize(requests: OtlpJson[]): OtlpJson {
  const resourceLogs = merge(requests, LOGS);
  return {resourceSpans: merge(requests, SPANS), ...(resourceLogs.length ? {resourceLogs} : {})};
}

function merge(requests: OtlpJson[], signal: typeof SPANS | typeof LOGS): any[] {
  const {scopes, items} = signal;
  const resources: any[] = [];
  for (const req of requests)
    for (const rs of req[signal.resources] ?? []) {
      let r = resources.find(
        x => eq(x.resource, rs.resource) && x.schemaUrl === rs.schemaUrl,
      );
      if (!r) resources.push((r = {...rs, [scopes]: []}));
      for (const raw of rs[scopes] ?? []) {
        const ss = {...raw, scope: pinHttpScope(raw.scope)};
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
