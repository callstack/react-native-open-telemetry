import {execFileSync, spawn} from 'node:child_process';
import path from 'node:path';
import {test as mobileBase} from '@e2e-dev/mobile';
import {test as webBase} from '@e2e-dev/web';
import {describe, expect, type App, type Screen} from 'e2e';
import {TEST_SESSION_TIMEOUTS} from '../../src/internal/testMode';
import type {Target} from '../harness/scenario';

if (process.env.VERIFY_UPDATE === '1')
  throw new Error('verify/e2e is compare-only: unset VERIFY_UPDATE (`bun verify --update --e2e` already does)');

const verifyDir = path.join(import.meta.dirname, '..');
process.env.VERIFY_DIR = verifyDir;
(globalThis as any).__dirname ??= path.join(verifyDir, 'harness');

const {startCollector} = await import('../harness/collector');
const {compareToExpected} = await import('../harness/compare');
export const {allScenarios} = await import('../scenarios');
type Collector = Awaited<ReturnType<typeof startCollector>>;

const LONG_PRESS_MS = 2500;
const ANDROID_OPTION_FILES = '/sdcard/Android/data/opentelemetry.example/files/otel-';

type LaunchOptions = Readonly<Record<string, string>>;
export type Device = Parameters<Parameters<typeof mobileBase>[2]>[0]['device'];

export async function withLaunchOptions(
  device: Device,
  target: string,
  options: LaunchOptions,
  body: (launch: () => Promise<void>) => Promise<void>,
) {
  const {deviceId} = device.unstable_raw;
  const shell = (cmd: string) => execFileSync('adb', ['-s', deviceId, 'shell', cmd]);
  const android = platformOf(target) === 'android';
  try {
    await body(async () => {
      if (android)
        for (const [name, value] of Object.entries(options))
          shell(`echo '${value}' > ${ANDROID_OPTION_FILES}${name} && chmod 644 ${ANDROID_OPTION_FILES}${name}`);
      const launchArguments = android ? [] : Object.entries(options).map(([name, value]) => `--otel-${name}=${value}`);
      await device.openApp('opentelemetry.example', {relaunch: true, launchArguments});
    });
  } finally {
    if (android) shell(`rm -f ${ANDROID_OPTION_FILES}*`);
  }
}

export const COLLECTOR_PORT = 4318;

export const bundleIdOf = (targetName: string) => (targetName.endsWith('-expo') ? 'opentelemetry.example.expo' : 'opentelemetry.example');

export const platformOf = (targetName: string) => targetName.split('-')[0] as 'android' | 'ios' | 'web';

export const MOBILE = ['android', 'ios'];

const collector = [
  async ({}, use: (c: Collector) => Promise<void>) => {
    const c = await startCollector({port: COLLECTOR_PORT, artifactsDir: path.join(verifyDir, 'artifacts')});
    await use(c);
    await c.close();
  },
  {scope: 'worker'},
] as const;

export const webTest = webBase.extend<{target: string}, {collector: Collector}>({
  collector,
  target: async ({platform, browser}, use) => {
    await browser.route('**/echo', route => route.continue({url: `http://localhost:${COLLECTOR_PORT}/echo`}));
    await use(platform);
  },
});

export const test = mobileBase.extend<{target: string}, {collector: Collector; installed: void}>({
  collector,
  installed: [
    async ({device}, use) => {
      const {app} = await device.installApp();
      if (device.unstable_raw.session.includes('android'))
        execFileSync('adb', ['-s', device.unstable_raw.deviceId, 'shell', `rm -f ${ANDROID_OPTION_FILES}*`]);
      await device.openApp(app);
      await device.closeApp();
      await use();
      await device.closeApp();
    },
    {scope: 'worker', auto: true},
  ],
  target: async ({device}, use) => {
    await use(device.unstable_raw.session.replace(/^e2e-/, '').replace(/-\d+$/, ''));
  },
});

type Fixtures = {app: App; screen: Screen; collector: Collector; target: string};

export function anyTarget(title: string, body: (f: Fixtures) => Promise<void>) {
  test(title, {platforms: MOBILE}, async ({app, screen, collector, target}) => body({app, screen, collector, target}));
  describe('web', {platforms: ['web']}, () =>
    webTest(title, async ({app, screen, collector, target}) => body({app, screen, collector, target})),
  );
}

export function anyTargetWith(title: string, options: LaunchOptions, body: (f: Fixtures & {device?: Device; launch: () => Promise<void>}) => Promise<void>) {
  test(title, {platforms: MOBILE}, ({app, screen, collector, target, device}) =>
    withLaunchOptions(device, target, options, launch => body({app, screen, collector, target, device, launch})),
  );
  describe('web', {platforms: ['web']}, () =>
    webTest(title, async ({app, screen, collector, target, browser}) => {
      const launch = () => browser.goto(`/?${new URLSearchParams(options)}`);
      await body({app, screen, collector, target, launch});
    }),
  );
}

export type ScenarioSteps = {
  launch?: () => Promise<void>;
  afterBegin?: () => void;
  afterTap?: () => Promise<void>;
  crashes?: boolean;
  doneTimeout?: number;
  afterDone?: () => Promise<unknown>;
};

const restartOnResponsiveDevice = (app: App) =>
  app.restart().catch(e => {
    if (e.code !== 'ENGINE_FAILURE') throw e;
    return app.restart();
  });

export async function expectScenario(
  name: string,
  target: string,
  {app, screen, collector}: {app: App; screen: Screen; collector: Collector},
  steps: ScenarioSteps = {},
) {
  const s = allScenarios().find(x => x.name === name);
  if (!s) throw new Error(`unknown scenario ${name}`);
  test.skip(!s.targets.includes(platformOf(target)) && !s.targets.includes(target as Target), `${name} does not run on ${target}`);
  await (steps.launch ? steps.launch() : restartOnResponsiveDevice(app));

  collector.begin(name, platformOf(target), s.automaticScopes);
  steps.afterBegin?.();
  let actual;
  try {
    const button = screen.getByTestId(`scenario-${name}`);
    await screen.getByTestId('flush').waitFor();
    await screen.scrollUntilVisible(button);
    await button.tap();
    for (const id of s.taps) await screen.getByTestId(id).tap();
    for (const id of s.longPresses) await screen.getByTestId(id).longPress({duration: LONG_PRESS_MS});
    await steps.afterTap?.();
    if (steps.crashes) await until(() => collector.received() > 0, 15_000);
    else await expect(screen.getByTestId('scenario-done')).toBeVisible({timeout: steps.doneTimeout ?? 60_000});
    await steps.afterDone?.();
  } finally {
    actual = await collector.end();
  }
  const r = compareToExpected(name, platformOf(target), actual, {draft: process.env.VERIFY_E2E_DRAFT === '1'});
  if (!r.ok) throw new Error('\n' + r.report);
}

export async function tapFlush(screen: Screen, n: number, timeout = 10_000) {
  await screen.getByTestId('flush').tap();
  await expect(screen.getByTestId(`flush-done-${n}`)).toBeVisible({timeout});
}

const AWAY_MS = TEST_SESSION_TIMEOUTS.backgroundInactivityTimeout + 2_000;
export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export const away = () => wait(AWAY_MS);

export async function goAwayAndBack(device: Device, screen: Screen, target: string, whileAway: () => Promise<unknown> = away) {
  await expect(screen.getByTestId('waiting-background')).toBeVisible();
  await device.home();
  await whileAway();
  const open = () => device.openApp(bundleIdOf(target));
  await open().catch(open);
}

export async function until(ok: () => boolean, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (!ok() && Date.now() < end) await new Promise(r => setTimeout(r, 250));
  return ok();
}

export const DUPLICATE_OR_LEFTOVER_MS = 5_000;

export const relaunchAsNewVersion = (app: App, device: Device, target: string) =>
  target.endsWith('-expo') ? app.restart() : withLaunchOptions(device, target, {'service-version': '2'}, launch => launch());

export async function appExit(device: Device, target: string) {
  const {deviceId} = device.unstable_raw;
  const processes = () =>
    platformOf(target) === 'android'
      ? execFileSync('adb', ['-s', deviceId, 'shell', 'ps -A -o NAME'], {encoding: 'utf8'})
      : execFileSync('xcrun', ['simctl', 'spawn', deviceId, 'launchctl', 'list'], {encoding: 'utf8'});
  return until(() => !processes().split(/[\s:[]+/).includes(bundleIdOf(target)), 15_000);
}

const iosStreams = new Map<string, {lines: string[]}>();

export function deviceLog(platform: 'android' | 'ios', deviceId: string, needle: string): string[] {
  const out =
    platform === 'android'
      ? execFileSync('adb', ['-s', deviceId, 'logcat', '-d', '-v', 'raw', '-s', 'RNOtel:I', 'ReactNativeJS:I'], {encoding: 'utf8'})
      : (iosStreams.get(deviceId)?.lines ?? []).join('\n');
  return out.split('\n').filter(l => l.includes(needle));
}

export async function clearDeviceLog(platform: 'android' | 'ios', deviceId: string): Promise<void> {
  if (platform === 'android') execFileSync('adb', ['-s', deviceId, 'logcat', '-b', 'all', '-c']);
  else {
    const state = {lines: [] as string[]};
    iosStreams.set(deviceId, state);
    const child = spawn(
      'xcrun',
      ['simctl', 'spawn', deviceId, 'log', 'stream', '--timeout', '3m', '--style', 'compact', '--level', 'info',
        '--predicate', 'process == "OpenTelemetryExample" AND (eventMessage CONTAINS "RNOtel" OR eventMessage CONTAINS "[react-native-open-telemetry]")'],
      {stdio: ['ignore', 'pipe', 'ignore']},
    );
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d: string) => state.lines.push(...d.split('\n')));
    child.unref();
    (child.stdout as any).unref?.();
    process.on('exit', () => child.kill());
    await new Promise(r => setTimeout(r, 3_000));
  }
}
