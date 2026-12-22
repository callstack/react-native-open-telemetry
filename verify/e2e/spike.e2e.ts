import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import http from 'node:http';
import {MOBILE, platformOf, test, withLaunchOptions} from './harness';
import {decodeRequest, toOtlpJson} from '../harness/otlpJson';
import zlib from 'node:zlib';

type Item = {name: string; session?: string; version?: string};
type Mode = 'ok' | 'hang' | 'count-then-hang' | 'poison';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const attr = (attrs: any[] = [], key: string) => attrs.find(a => a.key === key)?.value?.stringValue;

class Server {
  mode: Mode = 'ok';
  got: Item[] = [];
  emitted = 0;
  private server?: http.Server;
  private counter = http.createServer((req, res) => {
    this.emitted = Math.max(this.emitted, Number(req.url!.split('ignored=')[1] ?? 0));
    res.end('{}');
  }).listen(4353);
  async up(mode: Mode = 'ok') {
    this.mode = mode;
    if (this.server) return;
    this.server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        if (this.mode === 'hang') return;
        let body = Buffer.concat(chunks);
        if (req.headers['content-encoding'] === 'gzip') body = zlib.gunzipSync(body);
        const signal = req.url!.endsWith('logs') ? 'logs' : 'traces';
        const json: any = toOtlpJson(decodeRequest(body, signal), signal);
        const items: Item[] = [...(json.resourceSpans ?? []), ...(json.resourceLogs ?? [])].flatMap((r: any) =>
          [...(r.scopeSpans ?? []), ...(r.scopeLogs ?? [])].flatMap((s: any) =>
            [...(s.spans ?? []), ...(s.logRecords ?? [])].map((x: any) => ({
              name: x.name ?? attr(x.attributes, 'exception.message'),
              session: attr(x.attributes, 'session.id'),
              version: attr(r.resource?.attributes, 'service.version'),
            }))));
        if (this.mode === 'poison' && items.some(i => i.name === 's5')) return void res.writeHead(400).end();
        this.got.push(...items);
        if (this.mode !== 'count-then-hang') res.writeHead(200).end();
      });
    });
    await new Promise<void>(r => this.server!.listen(4352, r));
  }
  async down() {
    const s = this.server;
    this.server = undefined;
    s?.closeAllConnections();
    if (s) await new Promise(r => s.close(r));
  }
  async close() {
    await this.down();
    this.counter.closeAllConnections();
    await new Promise(r => this.counter.close(r));
  }
}

const RUNS: Record<string, {crash?: boolean; jvm?: boolean; first: 'down' | Mode; seconds: number}> = {
  'offline, kill, relaunch online': {first: 'down', seconds: 12},
  'online, kill, relaunch': {first: 'ok', seconds: 12},
  'server hangs, kill, relaunch': {first: 'hang', seconds: 12},
  'killed after the server stored it, before the reply': {first: 'count-then-hang', seconds: 8},
  'one batch answered 400': {first: 'poison', seconds: 14},
  'fatal JS error offline': {crash: true, first: 'down', seconds: 6},
  'JVM crash offline': {crash: true, jvm: true, first: 'down', seconds: 6},
  'fatal JS error, server hangs': {crash: true, first: 'hang', seconds: 6},
};

for (const buffer of process.env.SPIKE_OUT ? ['off', 'on'] : [])
  for (const [title, run] of Object.entries(RUNS))
    for (let n = 1; n <= Number(process.env.SPIKE_TIMES ?? 1); n++)
    if (new RegExp(process.env.SPIKE_ONLY ?? '').test(`${title} ${buffer}`)) test(`spike ${title}, buffer ${buffer} ${n}`, {platforms: MOBILE}, async ({device, screen, target}) => {
      const {deviceId} = device.unstable_raw;
      const android = platformOf(target) === 'android';
      const pid = () => {
        try {
          return android
            ? execFileSync('adb', ['-s', deviceId, 'shell', 'pidof', 'opentelemetry.example']).toString().trim()
            : execFileSync('pgrep', ['-f', `${deviceId}/.*OpenTelemetryExample.app/OpenTelemetryExample`]).toString().trim().split('\n')[0]!;
        } catch {
          return '';
        }
      };
      const kill = () =>
        android ? execFileSync('adb', ['-s', deviceId, 'shell', 'am', 'force-stop', 'opentelemetry.example']) : pid() && execFileSync('kill', ['-9', pid()]);
      const server = new Server();
      try {
        if (run.first !== 'down') await server.up(run.first);
        await withLaunchOptions(device, target, {buffer, prod: '1', version: '1', ...(run.jvm ? {crash: '1'} : {})}, async launch => {
          await launch();
          if (!run.jvm) await screen.getByTestId(run.crash ? 'scenario-spike-fatal' : 'scenario-spike-stream').tap();
          await sleep(run.seconds * 1000);
        });
        const died = !pid();
        kill();
        const before = server.got.length;
        await server.up();
        server.mode = 'ok';
        await withLaunchOptions(device, target, {buffer, prod: '1', version: '2'}, async launch => {
          await launch();
          await sleep(run.crash ? 8_000 : 20_000);
        });
        kill();
        const spans = server.got.filter(i => /^s\d+$/.test(i.name));
        const logs = server.got.filter(i => /^r\d+$/.test(i.name));
        const unique = (x: Item[]) => new Set(x.map(i => i.name)).size;
        const line = {
          target, buffer, title, beforeRelaunch: before,
          ...(run.crash
            ? {died, fatal: server.got.filter(i => i.name === (run.jvm ? 'jvm-crash' : 'spike-fatal')).length, span: server.got.filter(i => i.name === 'before-crash').length}
            : {emitted: server.emitted, spans: unique(spans), duplicateSpans: spans.length - unique(spans), logs: `${unique(logs)}/${Math.floor(server.emitted / 10)}`}),
          versions: [...new Set(server.got.map(i => i.version))], sessions: new Set(server.got.map(i => i.session)).size,
        };
        appendFileSync(process.env.SPIKE_OUT!, JSON.stringify(line) + '\n');
      } finally {
        await server.close();
      }
    });
