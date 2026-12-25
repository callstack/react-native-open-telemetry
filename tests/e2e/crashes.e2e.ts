import {expect} from 'e2e';
import {appExit, DUPLICATE_OR_LEFTOVER_MS, expectScenario, goAwayAndBack, inStorage, MOBILE, platformOf, relaunchAsNewVersion, test, wait, withLaunchOptions} from './fixtures';

const STORED_IN_1970 = '1000';

for (const name of ['crash-android-next-launch', 'crash-android-after-js-error', 'crash-ios-next-launch', 'crash-ios-mach', 'crash-ios-signal'])
  test(name, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await expectScenario(name, target, {app, screen, collector}, {
      afterTap: async () => {
        if (name === 'crash-android-next-launch') await goAwayAndBack(device, screen, target);
        await appExit(device, target);
        if (platformOf(target) === 'android') inStorage(device, target, `cd crashes && mv * ${STORED_IN_1970}`);
        await relaunchAsNewVersion(app, device, target);
      },
      crashes: true,
      afterDone: async () => {
        if (platformOf(target) === 'android') await expect.poll(() => inStorage(device, target, 'find . -type f'), {timeout: 15_000}).toBe('');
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
