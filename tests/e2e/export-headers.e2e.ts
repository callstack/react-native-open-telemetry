import {expect} from 'e2e';
import {DUPLICATE_OR_LEFTOVER_MS, expectScenario, MOBILE, requestHeaders, test, wait, withLaunchOptions} from './fixtures';

test('export-headers', async ({app, screen, collector, target}) => {
  await expectScenario('export-headers', target, {app, screen, collector});
  const headersOf = (signal: string) => requestHeaders('export-headers', target, signal);
  expect(headersOf('traces').map(h => [h['x-api-key'], h['x-dataset']])).toEqual([['test', undefined]]);
  expect(headersOf('metrics').map(h => [h['x-api-key'], h['x-dataset']])).toEqual([['test', 'test']]);
});

test('export-timeout-and-compression', {platforms: MOBILE}, async ({app, screen, collector, target, device}) => {
  test.skip(!target.endsWith('-bare'), 'needs the bare apps: launch options reach them only');
  await withLaunchOptions({device}, target, {timeout: '2s', 'metrics-compression': 'none'}, launch =>
    expectScenario('export-headers', target, {app, screen, collector}, {
      launch,
      afterBegin: () => collector.ignore(1),
      afterDone: async () => {
        await expect.poll(() => collector.received('traces'), {timeout: 30_000}).toBeGreaterThan(0);
        await expect.poll(() => collector.received('metrics'), {timeout: 30_000}).toBeGreaterThan(0);
        const [givenUp] = await collector.givenUpAfterMs();
        expect(givenUp).toBeGreaterThan(1_500);
        expect(givenUp).toBeLessThan(5_000);
      },
    }),
  );
  const encodings = (signal: string) => [...new Set(requestHeaders('export-headers', target, signal).map(h => h['content-encoding']))];
  expect(encodings('traces')).toEqual(['gzip']);
  expect(encodings('metrics')).toEqual([undefined]);
});

test('metrics-delta', async ({app, screen, collector, target, device, browser}) => {
  await withLaunchOptions({device, browser}, target, {temporality: 'delta'}, launch =>
    expectScenario('metrics-delta', target, {app, screen, collector}, {
      launch,
      ...(device && {
        afterBegin: () => collector.refuse(503, Infinity),
        afterDone: async () => {
          await launch();
          await collector.refuse(503, 0);
          await expect.poll(() => collector.received('metrics'), {timeout: 30_000}).toBeGreaterThan(0);
          await wait(DUPLICATE_OR_LEFTOVER_MS);
        },
      }),
    }),
  );
});

test('metrics-delta-observable', async ({app, screen, collector, target, device}) => {
  test.skip(target !== 'ios-bare', 'a workaround for opentelemetry-swift');
  await withLaunchOptions({device}, target, {temporality: 'delta', 'observable-counter': 'on'}, launch =>
    expectScenario('metrics-delta-observable', target, {app, screen, collector}, {launch}),
  );
});

test('metrics-off', async ({app, screen, collector, target, device, browser}) => {
  await withLaunchOptions({device, browser}, target, {metrics: 'off'}, launch =>
    expectScenario('metrics-off', target, {app, screen, collector}, {launch}),
  );
});
