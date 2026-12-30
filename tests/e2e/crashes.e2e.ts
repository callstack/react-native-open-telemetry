import {expect} from 'e2e';
import {adbShell, appExit, bundleIdOf, DUPLICATE_OR_LEFTOVER_MS, expectScenario, goAwayAndBack, inStorage, MOBILE, platformOf, relaunchAsNewVersion, test, wait, withLaunchOptions} from './fixtures';

const STORED_IN_1970 = '1000';
const FREEZE_REPORTED_MS = 8_000;

for (const name of ['crash-android-next-launch', 'crash-android-after-js-error', 'crash-android-cpp', 'crash-ios-next-launch', 'crash-ios-mach', 'crash-ios-signal'])
  test(name, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await expectScenario(name, target, {app, screen, collector}, {
      afterTap: async () => {
        if (['crash-android-next-launch', 'crash-android-cpp'].includes(name)) await goAwayAndBack(device, screen, target);
        await appExit(device, target);
        if (platformOf(target) === 'android' && name !== 'crash-android-cpp') inStorage(device, target, `cd instrumentation/crashes && mv * ${STORED_IN_1970}`);
        if (name === 'crash-android-cpp') {
          await collector.refuse(503, Infinity);
          inStorage(device, target, 'rm -rf logs && touch logs');
          await relaunchAsNewVersion(app, device, target);
          await wait(DUPLICATE_OR_LEFTOVER_MS);
          inStorage(device, target, 'rm logs');
          await collector.refuse(503, 0);
        }
        await relaunchAsNewVersion(app, device, target);
      },
      crashes: true,
      afterDone: async () => {
        if (platformOf(target) === 'android') await expect.poll(() => inStorage(device, target, 'find . -type f ! -path "./instrumentation/launches/*"'), {timeout: 15_000}).toBe('');
        await app.restart();
        await wait(DUPLICATE_OR_LEFTOVER_MS);
      },
    });
  });

test('crash-android-unreportable', {platforms: ['android']}, async ({app, screen, device, target}) => {
  await app.restart();
  const button = screen.getByTestId('scenario-crash-android-unreportable');
  await screen.scrollUntilVisible(button);
  await button.tap();
  await appExit(device, target);
});

test('crash-ios-at-launch', {platforms: ['ios']}, async ({app, screen, collector, device, target}) => {
  await expectScenario('crash-ios-at-launch', target, {app, screen, collector}, {
    afterTap: async () => {
      await appExit(device, target);
      await withLaunchOptions({device}, target, {'service-version': '2', 'crash-at-launch': 'on'}, launch => launch());
      await appExit(device, target);
      await app.restart();
    },
    crashes: true,
    afterDone: async () => {
      await expect.poll(() => collector.received(), {timeout: 15_000}).toBeGreaterThan(1);
      await wait(DUPLICATE_OR_LEFTOVER_MS);
    },
  });
});

test('freeze-android', {platforms: ['android']}, async ({app, screen, collector, device, target}) => {
  const dialogsHidden = adbShell(device, 'settings get global hide_error_dialogs').trim();
  adbShell(device, 'settings put global hide_error_dialogs 0');
  try {
    await expectScenario('freeze-android', target, {app, screen, collector}, {
      afterTap: async () => {
        await wait(1_500);
        adbShell(device, 'input keyevent KEYCODE_TAB');
        await wait(9_500);
        await goAwayAndBack(device, screen, target);
        await relaunchAsNewVersion(app, device, target);
      },
      crashes: true,
      afterDone: async () => {
        await wait(DUPLICATE_OR_LEFTOVER_MS);
        await app.restart();
        await wait(DUPLICATE_OR_LEFTOVER_MS);
      },
    });
  } finally {
    adbShell(device, `settings put global hide_error_dialogs ${dialogsHidden}`);
  }
});

test('freeze-android-ignored', {platforms: ['android']}, async ({app, screen, collector, device, target}) => {
  await expectScenario('freeze-android-ignored', target, {app, screen, collector}, {
    afterTap: async () => {
      await device.home();
      await wait(5_000);
      adbShell(device, `am broadcast -f 0x10000000 -n ${bundleIdOf(target)}/androidx.profileinstaller.ProfileInstallReceiver -a androidx.profileinstaller.action.SKIP_FILE > /dev/null 2>&1 &`);
      await appExit(device, target);
      await app.restart();
      await screen.scrollUntilVisible(screen.getByTestId('scenario-handoff-basic'));
      await screen.getByTestId('scenario-handoff-basic').tap();
    },
    afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS),
  });
});

test('freeze-ios', {platforms: ['ios']}, async ({app, screen, collector, target}) => {
  await expectScenario('freeze-ios', target, {app, screen, collector}, {
    afterBegin: () => collector.refuse(503, Infinity),
    afterTap: async () => {
      await wait(FREEZE_REPORTED_MS);
      await app.restart();
      await collector.refuse(503, 0);
    },
    crashes: true,
    afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS),
  });
});

test('freeze-ios without crash reporting', {platforms: ['ios']}, async ({app, screen, collector, device, target}) => {
  test.skip(target !== 'ios-bare', 'launch options exist in the bare app');
  await withLaunchOptions({device}, target, {instrumentations: 'anr'}, launch =>
    expectScenario('freeze-ios', target, {app, screen, collector}, {launch, crashes: true, afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS)}),
  );
});

test('freeze-ios-ignored', {platforms: ['ios']}, async ({app, screen, collector, device, target}) => {
  await expectScenario('freeze-ios-ignored', target, {app, screen, collector}, {
    afterTap: () => goAwayAndBack(device, screen, target, () => wait(9_000)),
  });
});
