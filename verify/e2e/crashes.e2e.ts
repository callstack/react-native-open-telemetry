import {appExit, DUPLICATE_OR_LEFTOVER_MS, expectScenario, relaunchAsNewVersion, test, until, wait, withLaunchOptions} from './harness';

for (const name of ['crash-ios-next-launch', 'crash-ios-mach', 'crash-ios-signal'])
  test(name, {platforms: ['ios']}, async ({app, screen, collector, device, target}) => {
    await expectScenario(name, target, {app, screen, collector}, {
      afterTap: async () => {
        await appExit(device, target);
        await relaunchAsNewVersion(app, device, target);
      },
      crashes: true,
      afterDone: async () => {
        await app.restart();
        await wait(DUPLICATE_OR_LEFTOVER_MS);
      },
    });
  });

test('crash-ios-at-launch', {platforms: ['ios']}, async ({app, screen, collector, device, target}) => {
  await expectScenario('crash-ios-at-launch', target, {app, screen, collector}, {
    afterTap: async () => {
      await appExit(device, target);
      await withLaunchOptions(device, target, {'service-version': '2', 'crash-at-launch': 'on'}, launch => launch());
      await appExit(device, target);
      await app.restart();
    },
    crashes: true,
    afterDone: async () => {
      await until(async () => (await collector.received()) >= 2, 15_000);
      await wait(DUPLICATE_OR_LEFTOVER_MS);
    },
  });
});
