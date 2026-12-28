import {expect} from 'e2e';
import {expectScenario, requestHeaders, test, withLaunchOptions} from './fixtures';

test('export-headers', async ({app, screen, collector, target}) => {
  await expectScenario('export-headers', target, {app, screen, collector});
  const headersOf = (signal: string) => requestHeaders('export-headers', target, signal);
  expect(headersOf('traces').map(h => [h['x-api-key'], h['x-dataset']])).toEqual([['test', undefined]]);
  expect(headersOf('metrics').map(h => [h['x-api-key'], h['x-dataset']])).toEqual([['test', 'test']]);
});

test('metrics-off', async ({app, screen, collector, target, device, browser}) => {
  await withLaunchOptions({device, browser}, target, {metrics: 'off'}, launch =>
    expectScenario('metrics-off', target, {app, screen, collector}, {launch}),
  );
});
