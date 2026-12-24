import fs from 'fs';
import os from 'os';
import path from 'path';
import {startCollector} from '../collector';

let server: Awaited<ReturnType<typeof startCollector>>;
let c: (typeof server)['js'];
let dir: string;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-'));
  server = await startCollector({port: 0, artifactsDir: dir});
  c = server.js;
});
afterEach(() => server.close());

const resourceOf = (language = 'nodejs') => ({attributes: [{key: 'telemetry.sdk.language', value: {stringValue: language}}]});
const body = (name: string, language?: string) =>
  JSON.stringify({
    resourceSpans: [
      {resource: resourceOf(language), scopeSpans: [{spans: [{traceId: '0a'.padEnd(32, '0'), spanId: '0a00000000000001', name}]}]},
    ],
  });
const post = (b: string) =>
  fetch(`${server.url}/v1/traces`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: b,
  });

test('collector refuses then accepts', async () => {
  c.begin('s');
  c.refuse(503, 1);
  expect((await post(body('first'))).status).toBe(503);
  expect((await post(body('second'))).status).toBe(200);
  const out = c.end();
  const spans = out.resourceSpans![0].scopeSpans[0].spans;
  expect(spans.map((s: any) => s.name)).toEqual(['second']);
  expect(fs.existsSync(path.join(dir, 's.js.otlp.json'))).toBe(true);
  expect(fs.existsSync(path.join(dir, 'raw', 's.js', '0.json'))).toBe(true);
  expect(fs.existsSync(path.join(dir, 'raw', 's.js', '0.traces.headers.json'))).toBe(true);
});

test('collector hides what the SDK records in every app, unless the scenario is about it', async () => {
  const automatic = JSON.stringify({resourceSpans: [{resource: resourceOf(), scopeSpans: [{scope: {name: 'io.opentelemetry.lifecycle'}, spans: [{name: 'AppStart', attributes: []}]}]}]});
  c.begin('s');
  c.refuse(503, 1);
  expect((await post(automatic)).status).toBe(200);
  expect(c.received()).toBe(0);
  expect((await post(body('own'))).status).toBe(503);
  c.begin('s', ['io.opentelemetry.lifecycle']);
  await post(automatic);
  expect(c.received()).toBe(1);
});

test('platforms sharing the collector keep their own scenario, requests and refusals', async () => {
  const platforms = {java: 'android', swift: 'ios', webjs: 'web'};
  const {android, ios, web} = server;
  android.begin('a');
  ios.begin('b');
  web.begin('b');
  android.refuse(503, Infinity);
  const statuses = await Promise.all(Object.entries(platforms).map(async ([language, p]) => (await post(body(p, language))).status));
  expect(statuses).toEqual([503, 200, 200]);
  android.refuse(503, 0);
  await post(body('android', 'java'));
  const names = [android.end(), ios.end(), web.end()].map(o => o.resourceSpans![0].scopeSpans[0].spans.map((s: any) => s.name));
  expect(names).toEqual([['android'], ['ios'], ['web']]);
  expect((await post(body('unidentified', ''))).status).toBe(400);
});

test('a busy port is an error, not a hang', async () => {
  await expect(startCollector({port: Number(new URL(server.url).port)})).rejects.toThrow('EADDRINUSE');
});

test('collector answers CORS preflight', async () => {
  const r = await fetch(`${server.url}/v1/traces`, {
    method: 'OPTIONS',
    headers: {origin: 'http://x.test'},
  });
  expect(r.status).toBe(204);
  expect(r.headers.get('access-control-allow-origin')).toBe('*');
});

test('collector decodes protobuf bodies', async () => {
  const {Root} = require('protobufjs');
  const root = new Root();
  root.resolvePath = (_o: string, t: string) => path.join(__dirname, '..', 'proto', t);
  root.loadSync('opentelemetry/proto/collector/trace/v1/trace_service.proto');
  const T = root.lookupType('opentelemetry.proto.collector.trace.v1.ExportTraceServiceRequest');
  const buf = T.encode(T.fromObject({resourceSpans: [{resource: resourceOf(), scopeSpans: [{spans: [
    {traceId: Buffer.from('0a'.padEnd(32, '0'), 'hex'), spanId: Buffer.from('0a00000000000001', 'hex'), name: 'pb', startTimeUnixNano: '1767225600000000000'},
  ]}]}]})).finish();
  c.begin('p');
  const r = await fetch(`${server.url}/v1/traces`, {method: 'POST', headers: {'content-type': 'application/x-protobuf'}, body: buf});
  expect(r.status).toBe(200);
  const s = c.end().resourceSpans![0].scopeSpans[0].spans[0];
  expect(s.spanId).toBe('0a00000000000001');
  expect(s.startTimeUnixNano).toBe('1767225600000000000');
  expect(fs.existsSync(path.join(dir, 'raw', 'p.js', '0.pb'))).toBe(true);
});

test('end without begin is an error, not a crash', async () => {
  expect(() => c.end()).toThrow('no scenario has begun on js');
  expect((await post(body('still alive'))).status).toBe(200);
});

test('begin clears stale raw files; headers are kept per request', async () => {
  c.begin('r');
  await post(body('a'));
  await post(body('b'));
  c.end();
  const raw = path.join(dir, 'raw', 'r.js');
  expect(fs.existsSync(path.join(raw, '0.traces.headers.json'))).toBe(true);
  expect(fs.existsSync(path.join(raw, '1.traces.headers.json'))).toBe(true);
  c.begin('r');
  await post(body('c'));
  c.end();
  expect(fs.readdirSync(raw).sort()).toEqual(['0.json', '0.traces.headers.json']);
});

test('begin rejects unsafe scenario names', () => {
  for (const name of ['', 'a/b', '..', '../x']) expect(() => c.begin(name)).toThrow('bad scenario name');
});

test('collector gunzips content-encoding: gzip bodies', async () => {
  c.begin('g');
  const r = await fetch(`${server.url}/v1/traces`, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'content-encoding': 'gzip'},
    body: require('zlib').gzipSync(body('zipped')),
  });
  expect(r.status).toBe(200);
  const out = c.end();
  expect(out.resourceSpans![0].scopeSpans[0].spans.map((s: any) => s.name)).toEqual(['zipped']);
});
