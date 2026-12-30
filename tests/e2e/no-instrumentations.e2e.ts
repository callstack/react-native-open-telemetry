import {expect} from 'e2e';
import {appExit, bufferFiles, bundleIdOf, DUPLICATE_OR_LEFTOVER_MS, expectScenario, goAwayAndBack, MOBILE, platformOf, test, wait, withLaunchOptions} from './fixtures';

test('no-instrumentations', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await withLaunchOptions({device}, target, {instrumentations: 'none'}, async launch => {
    const android = platformOf(target) === 'android';
    await expectScenario('no-instrumentations', target, {app, screen, collector}, {
      launch: async () => {
        const crash = screen.getByTestId(android ? 'scenario-crash-android-next-launch' : 'scenario-crash-ios-signal');
        for (const start of [() => app.restart(), launch]) {
          await start();
          await screen.scrollUntilVisible(crash);
          await crash.tap();
          if (android) await goAwayAndBack(device, screen, target);
          await appExit(device, target);
          if (start !== launch) expect(bufferFiles(device, target, 'instrumentation/crashes')).not.toEqual([]);
        }
        await launch();
      },
      afterDone: async () => {
        await device.home();
        await wait(DUPLICATE_OR_LEFTOVER_MS);
        await device.openApp(bundleIdOf(target));
        for (const folder of ['instrumentation/crashes', 'instrumentation/launches']) expect(bufferFiles(device, target, folder)).toEqual([]);
      },
    });
  });
});
