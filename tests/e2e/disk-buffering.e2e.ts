import {execFileSync} from 'node:child_process';
import {chmodSync, mkdirSync} from 'node:fs';
import path from 'node:path';
import {expect} from 'e2e';
import {appExit, bundleIdOf, DUPLICATE_OR_LEFTOVER_MS, expectScenario, goAwayAndBack, MOBILE, platformOf, relaunchAsNewVersion, test, wait, withLaunchOptions} from './fixtures';

const FATAL_CRASH_MS = 4_000;

test('disk-offline-relaunch', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('disk-offline-relaunch', target, {app, screen, collector}, {
    afterBegin: () => collector.refuse(503, Infinity),
    afterTap: () => goAwayAndBack(device, screen, target),
    afterDone: async () => {
      await relaunchAsNewVersion(app, device, target);
      await collector.refuse(503, 0);
      for (const signal of ['traces', 'logs', 'metrics'] as const)
        await expect.poll(() => collector.received(signal), {timeout: 30_000}).toBeGreaterThan(0);
      await wait(DUPLICATE_OR_LEFTOVER_MS);
    },
  });
});

test('disk-fatal-error-offline', {platforms: MOBILE}, async ({app, screen, collector, target}) => {
  await expectScenario('js-error-uncaught', target, {app, screen, collector}, {
    afterBegin: () => collector.refuse(503, Infinity),
    afterTap: async () => {
      await wait(FATAL_CRASH_MS);
      await app.restart();
      await collector.refuse(503, 0);
    },
    crashes: true,
    afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS),
  });
});

test('disk-rejected-batch', {platforms: MOBILE}, async ({app, screen, collector, target}) => {
  await expectScenario('disk-rejected-batch', target, {app, screen, collector}, {
    afterBegin: () => collector.refuse(400, 1),
  });
});

test('disk-buffering-off', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('disk-buffering-off', target, {app, screen, collector}, {
    launch: () => withLaunchOptions({device}, target, {'disk-buffering': 'off'}, launch => launch()),
    afterBegin: () => collector.refuse(503, Infinity),
    afterDone: async () => {
      await app.restart();
      await collector.refuse(503, 0);
      await wait(DUPLICATE_OR_LEFTOVER_MS);
    },
  });
});

for (const [title, exportUrl] of [['disk-buffering-turned-off', {}], ['disk-buffering-turned-off-without-export', {'export-url': 'not a url'}]] as const)
  test(title, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await expectScenario('disk-buffering-off', target, {app, screen, collector}, {
      afterBegin: () => collector.refuse(503, Infinity),
      afterDone: async () => {
        const crash = platformOf(target) === 'ios' ? 'crash-ios-signal' : 'crash-android-after-js-error';
        await screen.getByTestId(`scenario-${crash}`).tap();
        await appExit(device, target);
        await withLaunchOptions({device}, target, {'disk-buffering': 'off', ...exportUrl}, launch => launch());
        await collector.refuse(503, 0);
        await wait(DUPLICATE_OR_LEFTOVER_MS);
        await app.restart();
        await wait(DUPLICATE_OR_LEFTOVER_MS);
      },
    });
  });

for (const [title, scenario] of [['disk-write-failure', 'js-rejection-unhandled'], ['disk-write-failure-metrics', 'metrics-native']] as const)
  test(title, {platforms: ['ios']}, async ({app, screen, collector, device, target}) => {
    const container = execFileSync('xcrun', ['simctl', 'get_app_container', device.unstable_raw.deviceId, bundleIdOf(target), 'data'], {encoding: 'utf8'});
    const folders = ['spans', 'logs', 'metrics'].map(signal => path.join(container.trim(), 'Library/Caches/opentelemetry', signal));
    for (const folder of folders) mkdirSync(folder, {recursive: true});
    try {
      await expectScenario(scenario, target, {app, screen, collector}, {
        afterBegin: () => folders.forEach(folder => chmodSync(folder, 0o555)),
      });
    } finally {
      folders.forEach(folder => chmodSync(folder, 0o755));
    }
  });

test('disk-size-limit', {platforms: MOBILE}, async ({app, screen, collector, target}) => {
  await expectScenario('disk-size-limit', target, {app, screen, collector}, {
    afterBegin: () => collector.refuse(503, Infinity),
    afterDone: async () => {
      await app.restart();
      await collector.refuse(503, 0);
      await expect.poll(() => collector.received(), {timeout: 30_000}).toBeGreaterThan(3);
      await wait(DUPLICATE_OR_LEFTOVER_MS);
    },
  });
});
