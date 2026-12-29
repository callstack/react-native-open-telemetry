import {execFileSync} from 'child_process';
import fs from 'fs';
import path from 'path';
import {setTimeout as sleep} from 'timers/promises';

const ARTIFACTS = 'tests/artifacts';
const HEADERS = /^(\d+)\.(traces|logs|metrics)\.headers\.json$/;
const CONFIG = JSON.stringify({
  receivers: {otlp: {protocols: {http: {endpoint: '0.0.0.0:4318'}}}},
  exporters: {nop: {}},
  service: {pipelines: Object.fromEntries(['traces', 'logs', 'metrics'].map(signal => [signal, {receivers: ['otlp'], exporters: ['nop']}]))},
});

const docker = (...args: string[]) => execFileSync('docker', args, {encoding: 'utf8'}).trim();

let container: string;
let url: string;

beforeAll(async () => {
  container = docker('run', '--rm', '--detach', '--publish', '127.0.0.1::4318', 'otel/opentelemetry-collector:0.167.0', `--config=yaml:${CONFIG}`);
  url = `http://${docker('port', container, '4318')}`;
  while (!(await fetch(url).catch(() => undefined))) await sleep(250);
}, 120_000);

afterAll(() => docker('stop', container));

const recordings = fs.existsSync(ARTIFACTS) ? fs.readdirSync(ARTIFACTS, {recursive: true, encoding: 'utf8'}).filter(file => HEADERS.test(path.basename(file))) : [];

test.each(['js', 'web', 'android', 'ios'])('the Collector accepts every request recorded on %s', async platform => {
  const requests = recordings.filter(file => path.dirname(file).endsWith(`.${platform}`));
  expect(requests).not.toEqual([]);
  const rejected: string[] = [];
  for (const request of requests) {
    const [, number, signal] = HEADERS.exec(path.basename(request))!;
    const file = path.join(ARTIFACTS, request);
    const contentType = JSON.parse(fs.readFileSync(file, 'utf8'))['content-type'];
    const body = fs.readFileSync(path.join(path.dirname(file), `${number}.${contentType.includes('json') ? 'json' : 'pb'}`));
    const response = await fetch(`${url}/v1/${signal}`, {method: 'POST', headers: {'content-type': contentType}, body});
    if (!response.ok) rejected.push(`${request}: ${response.status} ${await response.text()}`);
  }
  expect(rejected).toEqual([]);
}, 60_000);
