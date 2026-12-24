import fs from 'node:fs';
import path from 'node:path';
import {expect} from 'e2e';
import {expectScenario, test, withLaunchOptions} from './fixtures';

test('export-headers', async ({app, screen, collector, target}) => {
  await expectScenario('export-headers', target, {app, screen, collector});
  const raw = path.join(import.meta.dirname, '..', 'artifacts', 'raw', `export-headers.${target.split('-')[0]}`);
  const files = fs.readdirSync(raw).filter(f => f.endsWith('.headers.json'));
  const headersOf = (signal: string) =>
    files.filter(f => f.endsWith(`.${signal}.headers.json`)).map(f => JSON.parse(fs.readFileSync(path.join(raw, f), 'utf8')));
  expect(headersOf('traces').map(h => [h['x-api-key'], h['x-dataset']])).toEqual([['test', undefined]]);
  expect(headersOf('metrics').map(h => [h['x-api-key'], h['x-dataset']])).toEqual([['test', 'test']]);
});

test('metrics-off', async ({app, screen, collector, target, device, browser}) => {
  await withLaunchOptions({device, browser}, target, {metrics: 'off'}, launch =>
    expectScenario('metrics-off', target, {app, screen, collector}, {launch}),
  );
});
