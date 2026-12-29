import assert from 'assert';
import fs from 'fs';
import path from 'path';
import type {OtlpJson} from './otlpJson';

export type Platform = 'js' | 'android' | 'ios' | 'web';

function spansOf(o: OtlpJson): Record<string, any> {
  const m: Record<string, any> = {};
  for (const rs of o.resourceSpans ?? [])
    for (const ss of rs.scopeSpans ?? [])
      for (const s of ss.spans ?? [])
        m[s.spanId] = {
          ...s,
          resource: rs.resource,
          resourceSchemaUrl: rs.schemaUrl,
          scope: ss.scope,
          scopeSchemaUrl: ss.schemaUrl,
        };
  let logs = 0;
  for (const rl of o.resourceLogs ?? [])
    for (const sl of rl.scopeLogs ?? [])
      for (const r of sl.logRecords ?? [])
        m[`log ${logs++}`] = {...r, name: r.eventName, resource: rl.resource, scope: sl.scope, scopeSchemaUrl: sl.schemaUrl};
  let metrics = 0;
  for (const rm of o.resourceMetrics ?? [])
    for (const sm of rm.scopeMetrics ?? [])
      for (const metric of sm.metrics ?? [])
        m[`metric ${metrics++}`] = {...metric, resource: rm.resource, scope: sm.scope, scopeSchemaUrl: sm.schemaUrl};
  return m;
}

const IOS_TIME_STEP_NS = 256n;
const TIME_KEYS = ['startTimeUnixNano', 'endTimeUnixNano'] as const;
const snapTime = (e: any, a: any, k: string) => {
  if (typeof e?.[k] !== 'string' || typeof a?.[k] !== 'string') return;
  const d = BigInt(e[k]) - BigInt(a[k]);
  if (d >= -IOS_TIME_STEP_NS && d <= IOS_TIME_STEP_NS) a[k] = e[k];
};

const IOS_SEVERITY_TEXT: Record<number, string> = {9: 'INFO', 13: 'WARN', 17: 'ERROR', 21: 'FATAL'};

const OKHTTP = 'io.opentelemetry.okhttp-3.0';
const URL_SESSION = {name: 'NSURLSession', version: '1.0.0'};
const OKHTTP_ONLY = ['network.peer.address', 'network.peer.port', 'network.protocol.version'];
const URL_SESSION_ONLY = ['http.request.body.size', 'http.response.body.size', 'network.connection.type', 'url.path', 'url.scheme'];
const without = (keys: string[], attributes: any[]) => attributes.filter(({key}) => !keys.includes(key));

function iosView(e: any, a: any) {
  delete e.scopeSchemaUrl;
  if (e.severityNumber) {
    delete e.droppedAttributesCount;
    if (a.severityText === IOS_SEVERITY_TEXT[a.severityNumber]) {
      delete a.severityText;
      delete e.severityText;
    }
    if (!e.timeUnixNano) delete a.timeUnixNano;
    return;
  }
  for (const attribute of e.attributes ?? []) if (attribute.key === 'android.app.state') attribute.key = 'ios.app.state';
  if (!e.spanId) return;
  if (e.scope.name === OKHTTP) {
    e.scope = URL_SESSION;
    e.attributes = without(OKHTTP_ONLY, e.attributes);
  }
  if (a.scope.name === URL_SESSION.name) a.attributes = without(URL_SESSION_ONLY, a.attributes);
  delete e.flags;
  delete e.traceState;
  for (const event of e.events ?? []) delete event.droppedAttributesCount;
  for (const l of e.links ?? []) {
    delete l.droppedAttributesCount;
    delete l.flags;
    delete l.traceState;
  }
  for (const k of TIME_KEYS) snapTime(e, a, k);
  (e.events ?? []).forEach((ev: any, i: number) => snapTime(ev, a.events?.[i], 'timeUnixNano'));
}

const readable = (o: unknown) =>
  JSON.parse(JSON.stringify(o), (k, v) => (k === 'attributes' ? Object.fromEntries(v.map((a: any) => [a.key, a.value])) : v));

export function assertExpected(scenario: string, platform: Platform, otlp: OtlpJson, {draft = false}: {draft?: boolean} = {}) {
  const file = path.join(process.env.VERIFY_DIR ?? 'tests', 'expected', `${scenario}.otlp.json`);
  const drafts = draft && !fs.existsSync(file);
  if (platform !== 'ios' && (drafts || process.env.VERIFY_UPDATE === '1')) {
    fs.writeFileSync(file, JSON.stringify(otlp, null, 2) + '\n');
    if (drafts) throw new Error(`drafted ${file}, review it`);
  }
  const expected = spansOf(JSON.parse(fs.readFileSync(file, 'utf8')));
  const actual = spansOf(otlp);
  if (platform === 'ios')
    for (const id in expected) if (actual[id]) iosView(expected[id], actual[id]);
  assert.deepStrictEqual(readable(actual), readable(expected));
}
