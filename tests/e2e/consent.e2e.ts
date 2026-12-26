import {execFileSync} from 'node:child_process';
import {existsSync, readdirSync} from 'node:fs';
import path from 'node:path';
import type {Device} from '@e2e-dev/mobile';
import {expect, type App} from 'e2e';
import {appData, appExit, bundleIdOf, DUPLICATE_OR_LEFTOVER_MS, expectScenario, goAwayAndBack, MOBILE, platformOf, relaunchAsNewVersion, test, wait, withLaunchOptions} from './fixtures';

const OFF = {enabled: 'off'};

async function unanswered(app: App, target: string, body: () => Promise<void>) {
  if (platformOf(target) === 'web') return body();
  await app.clearState();
  try {
    await body();
  } finally {
    await app.clearState();
  }
}

test('consent-off-then-on', async ({app, screen, collector, target, device, browser}) => {
  test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
  await unanswered(app, target, () =>
    withLaunchOptions({device, browser}, target, OFF, launch => expectScenario('consent-off-then-on', target, {app, screen, collector}, {launch})),
  );
});

for (const [title, scenario, options] of [
  ['consent-native', 'consent-native', OFF],
  ['consent-declined-before-start', 'consent-native', {'declined-before-start': 'on'}],
  ['consent-accepted-at-launch', 'consent-accepted-at-launch', {...OFF, 'accepted-at-launch': 'on'}],
] as const)
  test(title, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
    await unanswered(app, target, () =>
      withLaunchOptions({device}, target, options, launch => expectScenario(scenario, target, {app, screen, collector}, {launch})),
    );
  });

test('consent-declined-remembered', async ({app, screen, collector, target}) => {
  await unanswered(app, target, async () => {
    await app.restart();
    await screen.getByTestId('consent-off').tap();
    await expectScenario('consent-off-then-on', target, {app, screen, collector});
  });
});

test('consent-withdrawn-offline', async ({app, screen, collector, target}) => {
  await unanswered(app, target, () =>
    expectScenario('consent-withdrawn-offline', target, {app, screen, collector}, {
      afterBegin: () => collector.refuse(503, Infinity),
      afterDone: async () => {
        await collector.refuse(503, 0);
        await wait(DUPLICATE_OR_LEFTOVER_MS);
        await app.restart();
        await wait(DUPLICATE_OR_LEFTOVER_MS);
      },
    }),
  );
});

test('consent-accepted-remembered', async ({app, screen, collector, target, device, browser}) => {
  test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
  await unanswered(app, target, () =>
    withLaunchOptions({device, browser}, target, OFF, async launch => {
      await launch();
      await screen.getByTestId('consent-on').tap();
      if (!device) return expectScenario('handoff-basic', target, {app, screen, collector}, {launch});
      await expectScenario(platformOf(target) === 'ios' ? 'app-start-cold-ios' : 'app-start-cold', target, {app, screen, collector}, {
        launch,
        afterTap: () => goAwayAndBack(device, screen, target),
      });
    }),
  );
});

const storedFiles = (device: Device, target: string) => {
  if (platformOf(target) === 'android') {
    const {deviceId} = device.unstable_raw;
    return execFileSync('adb', ['-s', deviceId, 'shell', `su 0 sh -c 'cd /data/data/${bundleIdOf(target)}/cache/opentelemetry 2>/dev/null && find . -type f || true'`], {encoding: 'utf8'}).split('\n').filter(Boolean);
  }
  const root = path.join(appData(device, target), 'Library/Caches/opentelemetry');
  return existsSync(root)
    ? readdirSync(root, {recursive: true, withFileTypes: true}).filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name))
    : [];
};

const storedCrashes = (device: Device, target: string) => {
  if (platformOf(target) === 'android') return storedFiles(device, target);
  const reports = path.join(appData(device, target), 'Library/Caches/opentelemetry/crashes/Reports');
  expect(existsSync(reports)).toBe(true);
  return readdirSync(reports).filter(file => file.endsWith('.json'));
};

test('consent-crash-while-off', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await unanswered(app, target, () =>
    expectScenario('consent-crash-while-off', target, {app, screen, collector}, {
      afterTap: async () => {
        await appExit(device, target);
        expect(storedCrashes(device, target)).toEqual([]);
        await app.restart();
        await screen.getByTestId('consent-on').tap();
        await screen.getByTestId('scenario-handoff-basic').tap();
      },
      afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS),
    }),
  );
});

test('consent-withdrawn-without-logs-url', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
  await unanswered(app, target, async () => {
    await app.restart();
    await collector.begin('consent-withdrawn-without-logs-url', []);
    try {
      await collector.refuse(503, Infinity);
      const crash = screen.getByTestId(`scenario-${platformOf(target) === 'ios' ? 'crash-ios-signal' : 'crash-android-after-js-error'}`);
      const rejection = screen.getByTestId('scenario-js-rejection-unhandled');
      await screen.scrollUntilVisible(rejection);
      await rejection.tap();
      await expect(screen.getByTestId('scenario-done')).toBeVisible({timeout: 60_000});
      await screen.scrollUntilVisible(crash);
      await crash.tap();
      await appExit(device, target);
      await withLaunchOptions({device}, target, {logs: 'off'}, async launch => {
        await launch();
        await screen.getByTestId('consent-off').waitFor();
        // the launch without a logs url deletes the stored logs and crashes at init; the withdrawal has to delete what this launch stores
        await screen.scrollUntilVisible(screen.getByTestId('scenario-handoff-basic'));
        await screen.getByTestId('scenario-handoff-basic').tap();
        await expect(screen.getByTestId('scenario-done')).toBeVisible({timeout: 60_000});
        await expect.poll(() => storedFiles(device, target).join(), {timeout: 30_000}).toContain('/spans/');
        await screen.getByTestId('consent-off').tap();
        await expect.poll(() => storedFiles(device, target)).toEqual([]);
      });
    } finally {
      await collector.end();
    }
  });
});

test('consent-crash-after-agreeing-again', {platforms: ['ios']}, async ({app, screen, collector, device, target}) => {
  await unanswered(app, target, () =>
    expectScenario('crash-ios-signal', target, {app, screen, collector}, {
      afterBegin: async () => {
        await screen.getByTestId('consent-off').tap();
        await screen.getByTestId('consent-on').tap();
      },
      afterTap: async () => {
        await appExit(device, target);
        await relaunchAsNewVersion(app, device, target);
      },
      crashes: true,
      afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS),
    }),
  );
});
