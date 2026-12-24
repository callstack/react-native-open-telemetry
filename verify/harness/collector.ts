import fs from 'fs';
import http from 'http';
import path from 'path';
import zlib from 'zlib';
import {normalize, withoutAutomatic} from './normalize';
import {decodeRequest, toOtlpJson, type OtlpJson, type Signal} from './otlpJson';

export const COLLECTOR_PORT = 4318;

type Run = {
  name: string;
  automaticScopes: string[];
  refusal: {status: number; count: number};
  requests: {signal: Signal; json: OtlpJson}[];
};

const PLATFORM_OF_SDK: Record<string, string> = {java: 'android', swift: 'ios', webjs: 'web', nodejs: 'js'};

const senderOf = (request: OtlpJson) => {
  const attributes: any[] = Object.values(request)[0]?.[0]?.resource?.attributes ?? [];
  const language = attributes.find(a => a.key === 'telemetry.sdk.language')?.value.stringValue;
  const platform = PLATFORM_OF_SDK[language];
  if (!platform) throw new Error(`collector: unknown telemetry.sdk.language ${language}`);
  return platform;
};

export function connectCollector(url: string, platform: string) {
  const call = async (control: string, ...args: unknown[]) => {
    const r = await fetch(`${url}/_verify/${platform}/${control}`, {method: 'POST', body: JSON.stringify(args)});
    const {result, error} = await r.json();
    if (!r.ok) throw new Error(error);
    return result;
  };
  return {
    begin: (scenario: string, automaticScopes: string[] = []): Promise<void> => call('begin', scenario, automaticScopes),
    end: (): Promise<OtlpJson> => call('end'),
    refuse: (status: number, count?: number): Promise<void> => call('refuse', status, count),
    received: (signal?: Signal): Promise<number> => call('received', signal),
    includes: (text: string): Promise<boolean> => call('includes', text),
  };
}

export type Collector = ReturnType<typeof connectCollector>;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': '*',
};

export async function startCollector(opts: {port?: number; artifactsDir?: string} = {}) {
  const dir = opts.artifactsDir ?? path.join(__dirname, '..', 'artifacts');
  const runs = new Map<string, Run>();
  const runOf = (platform: string) => {
    const run = runs.get(platform);
    if (!run) throw new Error(`collector: no scenario has begun on ${platform}`);
    return run;
  };

  const controls: Record<string, (platform: string, ...args: any[]) => unknown> = {
    begin(platform, scenario, automaticScopes) {
      if (!/^[\w.-]+$/.test(scenario) || scenario.includes('..'))
        throw new Error(`collector: bad scenario name ${JSON.stringify(scenario)}`);
      const name = `${scenario}.${platform}`;
      runs.set(platform, {name, automaticScopes, refusal: {status: 0, count: 0}, requests: []});
      fs.rmSync(path.join(dir, 'raw', name), {recursive: true, force: true});
    },
    end(platform) {
      const run = runOf(platform);
      runs.delete(platform);
      const out = normalize(run.requests.map(r => r.json));
      fs.mkdirSync(dir, {recursive: true});
      fs.writeFileSync(path.join(dir, `${run.name}.otlp.json`), JSON.stringify(out, null, 2) + '\n');
      return out;
    },
    refuse(platform, status, count) {
      runOf(platform).refusal = {status, count: count ?? Infinity};
    },
    received: (platform, signal) => runOf(platform).requests.filter(r => !signal || r.signal === signal).length,
    includes: (platform, text) => JSON.stringify(runOf(platform).requests).includes(text),
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      let body = Buffer.concat(chunks);
      const send = (status: number, payload?: unknown) => {
        res.writeHead(status, {
          ...CORS,
          ...(payload === undefined ? {} : {'content-type': 'application/json'}),
        });
        res.end(payload === undefined ? undefined : JSON.stringify(payload));
      };
      try {
        if (req.headers['content-encoding'] === 'gzip') body = zlib.gunzipSync(body);
        const route = `${req.method} ${req.url?.split('?')[0]}`;
        if (req.method === 'OPTIONS') return send(204);
        const signal = /^POST \/v1\/(traces|logs|metrics)$/.exec(route)?.[1] as Signal | undefined;
        if (signal) {
          const isJson = (req.headers['content-type'] ?? '').includes('json');
          const request = toOtlpJson(isJson ? JSON.parse(body.toString()) : decodeRequest(body, signal), signal);
          const run = runs.get(senderOf(request));
          const json = run && withoutAutomatic(request, run.automaticScopes);
          if (!json) return send(200, {});
          if (run.refusal.count > 0) {
            run.refusal.count--;
            return send(run.refusal.status, {});
          }
          const raw = path.join(dir, 'raw', run.name);
          const n = run.requests.length;
          fs.mkdirSync(raw, {recursive: true});
          fs.writeFileSync(path.join(raw, `${n}.${isJson ? 'json' : 'pb'}`), body);
          fs.writeFileSync(path.join(raw, `${n}.${signal}.headers.json`), JSON.stringify(req.headers, null, 2));
          run.requests.push({signal, json});
          return send(200, {});
        }
        if (route === 'POST /echo') return send(200, {traceparent: req.headers.traceparent});
        const [, platform = '', name = ''] = /^POST \/_verify\/(\w+)\/(\w+)$/.exec(route) ?? [];
        const control = controls[name];
        if (control) return send(200, {result: control(platform, ...JSON.parse(body.toString()))});
        send(404, {});
      } catch (e) {
        send(400, {error: String(e)});
      }
    });
  });

  await new Promise<void>((resolve, reject) => server.on('error', reject).listen(opts.port ?? COLLECTOR_PORT, resolve));
  const port = (server.address() as {port: number}).port;

  return {
    url: `http://localhost:${port}`,
    close: () =>
      new Promise<void>(r => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
