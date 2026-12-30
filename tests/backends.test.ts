import {execFileSync} from 'child_process';
import fs from 'fs';
import {setTimeout as sleep} from 'timers/promises';

const COLLECTOR_PORT = '14318';
const PINNED_EPOCH = 1767225600n * 1_000_000_000n;
const START = BigInt(Date.now()) * 1_000_000n;

const compose = (...args: string[]) =>
  execFileSync('docker', ['compose', '-p', 'rn-otel-backend-tests', '-f', 'example/backends/docker-compose.yaml', ...args], {
    env: {...process.env, COLLECTOR_PORT},
    stdio: 'inherit',
  });

async function eventually(check: () => Promise<void>) {
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await sleep(1000);
    }
  }
}

function asSentByADevice(file: string, index: number) {
  let measured = 0;
  const live = (time: string) => String(START + (time === 'now' ? BigInt(++measured) * 1_000_000n : BigInt(time) % PINNED_EPOCH));
  const ownIds = (id: string) => id.replace(/^(0[a-f])0{6}/, `$1${String(index).padStart(6, '0')}`);
  return JSON.parse(fs.readFileSync(`tests/expected/${file}`, 'utf8'), (key, value) =>
    typeof value !== 'string' ? value : key.endsWith('UnixNano') ? live(value) : ownIds(value),
  );
}

async function send(signal: 'traces' | 'logs' | 'metrics', body: object) {
  const response = await fetch(`http://localhost:${COLLECTOR_PORT}/v1/${signal}`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
}

async function ask(url: string, params: Record<string, string> = {}) {
  const response = await fetch(`${url}?${new URLSearchParams(params)}`, {headers: {accept: 'application/json'}});
  if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
  return (await response.json()) as any;
}

const askLogs = async (query: string): Promise<Record<string, string>[]> => {
  const response = await fetch(`http://localhost:9428/select/logsql/query?${new URLSearchParams({query})}`);
  if (!response.ok) throw new Error(`${query}: ${response.status} ${await response.text()}`);
  return (await response.text()).split('\n').filter(Boolean).map(line => JSON.parse(line));
};
const logsWhere = (field: string, value: string) => askLogs(`"service.name":="verify" "${field}":="${value}"`);

const tracesOfSession = async (session: string): Promise<string[]> => {
  const {traces} = await ask('http://localhost:3200/api/search', {q: `{ span.session.id = "${session}" }`, limit: '100'});
  return traces.map((t: any) => t.traceID.padStart(32, '0'));
};

const hex = (id = '') => Buffer.from(id, 'base64').toString('hex');
const spansOfTrace = async (traceId: string): Promise<string[]> => {
  const {trace} = await ask(`http://localhost:3200/api/v2/traces/${traceId}`);
  return (trace.resourceSpans ?? [])
    .flatMap((r: any) => r.scopeSpans.flatMap((s: any) => s.spans))
    .map((s: any) => `${s.name}: ${hex(s.spanId)} in ${hex(s.parentSpanId)}`);
};

const sessionOf = (item: any): string => item.attributes?.find((a: any) => a.key === 'session.id')?.value.stringValue;

const devices = fs.readdirSync('tests/expected').map(asSentByADevice);
const logs: any[] = devices.flatMap(d => d.resourceLogs ?? []).flatMap(r => r.scopeLogs).flatMap(s => s.logRecords);
const spans: any[] = devices.flatMap(d => d.resourceSpans).flatMap(r => r.scopeSpans).flatMap(s => s.spans);

beforeAll(async () => {
  compose('up', '--detach', '--force-recreate', '--renew-anon-volumes', 'otel-collector', 'victoria-logs', 'tempo', 'prometheus');
  await eventually(() => send('traces', {}));
  for (const {resourceSpans, resourceLogs} of devices) {
    await send('traces', {resourceSpans});
    await send('logs', {resourceLogs});
  }
}, 300_000);

afterAll(() => compose('down', '--volumes'), 60_000);

test.each(['app.crash', 'exception', 'device.anr'])(
  'every %s is found by its name and leads to the logs and traces of its session',
  name =>
    eventually(async () => {
      const found = (await logsWhere('event_name', name)).map(l => l['session.id']!);
      expect(found.sort()).toEqual(logs.filter(l => l.eventName === name).map(sessionOf).sort());
      for (const session of new Set(found)) {
        const events = (await logsWhere('session.id', session)).map(l => l.event_name);
        expect(events.sort()).toEqual(logs.filter(l => sessionOf(l) === session).map(l => l.eventName).sort());
        const traces = new Set(spans.filter(s => sessionOf(s) === session).map(s => s.traceId));
        expect((await tracesOfSession(session)).sort()).toEqual([...traces].sort());
      }
    }),
  90_000,
);

test('every trace has the right parents, also between JS and native code', async () => {
  await eventually(async () => {
    for (const traceId of new Set(spans.map(s => s.traceId))) {
      const sent = spans.filter(s => s.traceId === traceId).map(s => `${s.name}: ${s.spanId} in ${s.parentSpanId ?? ''}`);
      expect((await spansOfTrace(traceId)).sort()).toEqual(sent.sort());
    }
  });
}, 90_000);

test('the counters and histograms of two devices add up', async () => {
  for (const model of ['Pixel 9', 'iPhone18,1']) {
    const {resourceMetrics} = asSentByADevice('metrics-delta.otlp.json', 0);
    resourceMetrics[0].resource.attributes.push({key: 'device.model.identifier', value: {stringValue: model}});
    await send('metrics', {resourceMetrics});
  }
  await eventually(async () => {
    const {data} = await ask('http://localhost:9090/api/v1/query', {
      query: 'sum by (__name__) ({__name__=~"cart_adds_total|native_adds_total|cart_load_count|cart_load_sum"})',
    });
    expect(Object.fromEntries(data.result.map((r: any) => [r.metric.__name__, r.value[1]]))).toEqual({
      cart_adds_total: '10',
      native_adds_total: '10',
      cart_load_count: '4',
      cart_load_sum: '10',
    });
  });
}, 90_000);

test('5 of 10 app sessions are without a native crash or a fatal JS error', async () => {
  const service = {key: 'service.name', value: {stringValue: 'crash-free'}};
  const os = {key: 'os.name', value: {stringValue: 'iOS'}};
  const sent = [
    {file: 'session-events', devices: [1, 2, 3, 4], attributes: [service, os]},
    {file: 'session-events', devices: [5], attributes: [service]},
    {file: 'crash-ios-at-launch', devices: [1, 1, 2], attributes: [service, os]},
    {file: 'js-error-uncaught', devices: [3], attributes: [service, os]},
    {file: 'js-rejection-unhandled', devices: [4], attributes: [service, os]},
  ];
  for (const {file, devices, attributes} of sent) {
    for (const device of devices) {
      const {resourceLogs} = asSentByADevice(`${file}.otlp.json`, device);
      for (const {resource} of resourceLogs) resource.attributes = attributes;
      await send('logs', {resourceLogs});
    }
  }
  const query = `"service.name":="crash-free" "os.name":* event_name:in("session.start", "app.crash", "exception")
    | stats count_uniq("session.id") sessions, count_uniq("session.id") if (severity_number:=21) crashed
    | math 1 - crashed / sessions as crash_free`;
  await eventually(async () => {
    expect(await askLogs(query)).toEqual([{sessions: '10', crashed: '5', crash_free: '0.5'}]);
  });
}, 90_000);
