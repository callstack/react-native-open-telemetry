import {execFileSync, spawn} from 'node:child_process';
import fs, {existsSync, readdirSync} from 'node:fs';
import path from 'node:path';
import type {Device} from '@e2e-dev/mobile';
import type {Browser} from '@e2e-dev/web';
import {expect, test as base, type App, type Screen, type ServiceValue} from 'e2e';
import type config from '../../e2e.config';
import {TEST_SESSION_TIMEOUTS} from '../../src/internal/testMode';
import {COLLECTOR_PORT, type startCollector} from '../harness/collector';
import {assertExpected} from '../harness/compare';
import type {Target} from '../harness/scenario';
import {allScenarios} from '../scenarios';

if (process.env.VERIFY_UPDATE === '1')
  throw new Error('tests/e2e is compare-only: unset VERIFY_UPDATE');

const LONG_PRESS_MS = 2500;
const ANDROID_OPTION_FILES = '/sdcard/Android/data/opentelemetry.example/files/otel-';

type LaunchOptions = Readonly<Record<string, string>>;

export async function withLaunchOptions(
  {device, browser}: {device?: Device; browser?: Browser},
  target: string,
  options: LaunchOptions,
  body: (launch: () => Promise<void>) => Promise<void>,
) {
  if (!device) return body(async () => void (await browser!.goto(`/?${new URLSearchParams(options)}`)));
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

export const bundleIdOf = (targetName: string) => (targetName.endsWith('-expo') ? 'opentelemetry.example.expo' : 'opentelemetry.example');

export const adbShell = (device: Device, command: string) =>
  execFileSync('adb', ['-s', device.unstable_raw.deviceId, 'shell', command], {encoding: 'utf8'});

export const inStorage = (device: Device, target: string, command: string) =>
  adbShell(device, `su 0 sh -c 'cd /data/data/${bundleIdOf(target)}/cache/opentelemetry && ${command}'`);

export const platformOf = (targetName: string) => targetName.split('-')[0] as 'android' | 'ios' | 'web';

export const MOBILE = ['android', 'ios'] as const;

type Collector = ServiceValue<Awaited<ReturnType<typeof startCollector>>['web']>;

export const test = base.extend<{target: string}, {collector: Collector; installed: void}, typeof config>({
  collector: [async ({platform, services}, use) => use(services.collector[platform]), {scope: 'worker'}],
  installed: [
    async ({device}, use) => {
      if (!device) return use();
      const {app} = await device.installApp();
      if (device.unstable_raw.session.includes('android'))
        adbShell(device, `rm -f ${ANDROID_OPTION_FILES}*`);
      await device.openApp(app);
      await device.closeApp();
      await use();
      await device.closeApp();
    },
    {scope: 'worker', auto: true},
  ],
  target: async ({platform, device, browser}, use) => {
    await browser?.route('**/echo', route => route.continue({url: `http://localhost:${COLLECTOR_PORT}/echo`}));
    await use(device?.unstable_raw.session.replace(/^e2e-/, '').replace(/-\d+$/, '') ?? platform);
  },
});

export type ScenarioSteps = {
  launch?: () => Promise<void>;
  afterBegin?: () => void | Promise<void>;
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

  await collector.begin(name, s.automaticScopes);
  await steps.afterBegin?.();
  let actual;
  try {
    const button = screen.getByTestId(`scenario-${name}`);
    await screen.getByTestId('flush').waitFor();
    await screen.scrollUntilVisible(button);
    await button.tap();
    for (const id of s.taps) await screen.getByTestId(id).tap();
    for (const id of s.longPresses) await screen.getByTestId(id).longPress({duration: LONG_PRESS_MS});
    await steps.afterTap?.();
    if (steps.crashes) await expect.poll(() => collector.received(), {timeout: 15_000}).toBeGreaterThan(0);
    else await expect(screen.getByTestId('scenario-done')).toBeVisible({timeout: steps.doneTimeout ?? 60_000});
    await steps.afterDone?.();
  } finally {
    actual = await collector.end();
  }
  assertExpected(name, platformOf(target), actual, {draft: process.env.VERIFY_E2E_DRAFT === '1'});
}

export function requestHeaders(name: string, target: string, signal: string): Record<string, string>[] {
  const raw = path.join(import.meta.dirname, '..', 'artifacts', 'raw', `${name}.${platformOf(target)}`);
  return fs.readdirSync(raw)
    .filter(f => f.endsWith(`.${signal}.headers.json`))
    .map(f => JSON.parse(fs.readFileSync(path.join(raw, f), 'utf8')));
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

export const DUPLICATE_OR_LEFTOVER_MS = 5_000;

export const relaunchAsNewVersion = (app: App, device: Device, target: string) =>
  target.endsWith('-expo') ? app.restart() : withLaunchOptions({device}, target, {'service-version': '2'}, launch => launch());

export const appData = (device: Device, target: string) =>
  execFileSync('xcrun', ['simctl', 'get_app_container', device.unstable_raw.deviceId, bundleIdOf(target), 'data'], {encoding: 'utf8'}).trim();

export const storedFiles = (device: Device, target: string) => {
  if (platformOf(target) === 'android') return inStorage(device, target, 'find . -type f').split('\n').filter(Boolean);
  const folder = path.join(appData(device, target), 'Library/Caches/opentelemetry');
  return existsSync(folder) ? readdirSync(folder, {recursive: true, withFileTypes: true}).filter(entry => entry.isFile()).map(entry => entry.name) : [];
};

export async function appExit(device: Device, target: string) {
  const {deviceId} = device.unstable_raw;
  const processes = () =>
    platformOf(target) === 'android'
      ? adbShell(device, 'ps -A -o NAME')
      : execFileSync('xcrun', ['simctl', 'spawn', deviceId, 'launchctl', 'list'], {encoding: 'utf8'});
  await expect.poll(() => processes().split(/[\s:[]+/), {timeout: 0}).not.toContain(bundleIdOf(target));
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
        '--predicate', 'process BEGINSWITH "OpenTelemetryEx" AND (subsystem == "io.opentelemetry.swift" OR eventMessage CONTAINS "RNOtel" OR eventMessage CONTAINS "[react-native-open-telemetry]")'],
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

export const bufferFiles = (device: Device, target: string, signal: string): string[] => {
  if (platformOf(target) === 'android') {
    const {deviceId} = device.unstable_raw;
    const out = execFileSync('adb', ['-s', deviceId, 'shell', `su 0 sh -c 'ls /data/data/${bundleIdOf(target)}/cache/opentelemetry/${signal} 2>/dev/null || true'`], {encoding: 'utf8'});
    return out.split('\n').map(line => line.trim()).filter(Boolean);
  }
  const folder = path.join(appData(device, target), 'Library/Caches/opentelemetry', signal);
  return fs.existsSync(folder) ? fs.readdirSync(folder) : [];
};
