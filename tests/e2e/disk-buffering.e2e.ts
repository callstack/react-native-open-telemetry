import {execFileSync} from 'node:child_process';
import {chmodSync, existsSync, mkdirSync, readdirSync} from 'node:fs';
import path from 'node:path';
import type {Device} from '@e2e-dev/mobile';
import {expect} from 'e2e';
import {appData, appExit, bundleIdOf, clearDeviceLog, deviceLog, DUPLICATE_OR_LEFTOVER_MS, expectScenario, goAwayAndBack, inStorage, MOBILE, platformOf, relaunchAsNewVersion, requestHeaders, tapFlush, test, wait, withLaunchOptions} from './fixtures';

const FATAL_CRASH_MS = 4_000;

const bufferFiles = (device: Device, target: string, signal: string): string[] => {
  if (platformOf(target) === 'android') {
    const {deviceId} = device.unstable_raw;
    const out = execFileSync('adb', ['-s', deviceId, 'shell', `su 0 sh -c 'ls /data/data/${bundleIdOf(target)}/cache/opentelemetry/${signal} 2>/dev/null || true'`], {encoding: 'utf8'});
    return out.split('\n').map(line => line.trim()).filter(Boolean);
  }
  const folder = path.join(appData(device, target), 'Library/Caches/opentelemetry', signal);
  return existsSync(folder) ? readdirSync(folder) : [];
};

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
  for (const signal of ['traces', 'logs', 'metrics'])
    expect([...new Set(requestHeaders('disk-offline-relaunch', target, signal).map(h => h['content-encoding']))], signal).toEqual(['gzip']);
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

test('disk-rejected-batch', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  const ios = platformOf(target) === 'ios';
  const {deviceId} = device.unstable_raw;
  if (ios) await clearDeviceLog('ios', deviceId);
  await expectScenario('disk-rejected-batch', target, {app, screen, collector}, {
    afterBegin: () => collector.refuse(400, 1),
  });
  if (!ios) return;
  const warnings = () => deviceLog('ios', deviceId, 'Failed to export').map(line => line.slice(line.indexOf('Failed to export')));
  await expect.poll(warnings, {timeout: 10_000}).toEqual(['Failed to export traces. Server responded with HTTP status code 400.']);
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
    const folders = ['spans', 'logs', 'metrics'].map(signal => path.join(appData(device, target), 'Library/Caches/opentelemetry', signal));
    for (const folder of folders) mkdirSync(folder, {recursive: true});
    try {
      await expectScenario(scenario, target, {app, screen, collector}, {
        afterBegin: () => folders.forEach(folder => chmodSync(folder, 0o555)),
      });
    } finally {
      folders.forEach(folder => chmodSync(folder, 0o755));
    }
  });

const PAST_EXPIRY_MS = 19 * 60 * 60 * 1000;

test('disk-expired-batch', {platforms: ['android']}, async ({app, screen, collector, device, target}) => {
  await app.restart();
  collector.begin('disk-expired-batch');
  try {
    await collector.refuse(503, Infinity);
    const button = screen.getByTestId('scenario-js-rejection-unhandled');
    await screen.getByTestId('flush').waitFor();
    await screen.scrollUntilVisible(button);
    await button.tap();
    await expect(screen.getByTestId('scenario-done')).toBeVisible({timeout: 60_000});
    await expect.poll(() => inStorage(device, target, 'find logs -type f'), {timeout: 30_000}).not.toBe('');
    await device.closeApp();
    await appExit(device, target);
    const expired = Date.now() - PAST_EXPIRY_MS;
    for (const [i, name] of inStorage(device, target, 'ls logs').trim().split('\n').filter(Boolean).entries())
      inStorage(device, target, `cd logs && mv '${name}' '${expired - i}'`);
    await collector.refuse(503, 0);
    await app.restart();
    await expect.poll(() => inStorage(device, target, 'find logs -type f'), {timeout: 30_000}).toBe('');
    await wait(DUPLICATE_OR_LEFTOVER_MS);
    await expect.poll(() => collector.includes('unhandled'), {timeout: 1_000}).toBe(false);
  } finally {
    collector.end();
  }
});

test('disk-signal-off', {platforms: MOBILE}, async ({screen, collector, device, target}) => {
  test.skip(!['android-bare', 'ios-bare'].includes(target), 'needs the bare apps: launch options reach them only');
  await withLaunchOptions({device}, target, {}, launch => launch());
  await collector.begin('disk-signal-off');
  await collector.refuse(503, Infinity);
  const button = screen.getByTestId('scenario-disk-signal-off');
  await screen.getByTestId('flush').waitFor();
  await screen.scrollUntilVisible(button);
  await button.tap();
  await expect(screen.getByTestId('scenario-done')).toBeVisible({timeout: 60_000});
  await tapFlush(screen, 1);
  for (const signal of ['spans', 'logs', 'metrics'] as const)
    await expect.poll(() => bufferFiles(device, target, signal).length, {timeout: 30_000}).toBeGreaterThan(0);
  await withLaunchOptions({device}, target, {logs: 'off'}, launch => launch());
  await collector.refuse(503, 0);
  for (const signal of ['traces', 'metrics'] as const)
    await expect.poll(() => collector.received(signal), {timeout: 30_000}).toBeGreaterThan(0);
  await expect.poll(() => bufferFiles(device, target, 'logs').length, {timeout: 30_000}).toBe(0);
  await wait(DUPLICATE_OR_LEFTOVER_MS);
  expect(await collector.received('logs')).toBe(0);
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

test('disk-size-limit-mixed', {platforms: ['android']}, async ({app, screen, collector, device, target}) => {
  test.skip(target !== 'android-bare', 'disk-size-limit-mixed runs on android-bare only');
  await app.restart();
  collector.begin('disk-size-limit-mixed');
  collector.refuse(503, Infinity);
  try {
    const button = screen.getByTestId('scenario-disk-size-limit-mixed');
    await screen.getByTestId('flush').waitFor();
    await screen.scrollUntilVisible(button);
    await button.tap();
    await expect(screen.getByTestId('scenario-done')).toBeVisible({timeout: 150_000});
    const kilobytes = Number(inStorage(device, target, 'du -sk .').split('\t')[0]);
    const files = Number(inStorage(device, target, 'ls logs | wc -l').trim());
    expect(kilobytes, `buffer folders hold ${Math.round(kilobytes / 1024)} MB, the limit is 14 MB`).toBeLessThan(15 * 1024);
    expect(files, 'the newest batches must survive the eviction').toBeGreaterThan(0);
  } finally {
    collector.end();
  }
  execFileSync('adb', ['-s', device.unstable_raw.deviceId, 'shell', 'pm clear', bundleIdOf(target)]);
});
