import {appExit, DUPLICATE_OR_LEFTOVER_MS, expectScenario, goAwayAndBack, MOBILE, platformOf, test, wait, withLaunchOptions} from './fixtures';

test('no-instrumentations', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await withLaunchOptions({device}, target, {instrumentations: 'none'}, async launch => {
    const android = platformOf(target) === 'android';
    await expectScenario('no-instrumentations', target, {app, screen, collector}, {
      launch: async () => {
        await launch();
        const crash = screen.getByTestId(android ? 'scenario-crash-android-next-launch' : 'scenario-crash-ios-signal');
        await screen.scrollUntilVisible(crash);
        await crash.tap();
        if (android) await goAwayAndBack(device, screen, target);
        await appExit(device, target);
        await launch();
      },
      afterDone: async () => {
        await device.home();
        await wait(DUPLICATE_OR_LEFTOVER_MS);
      },
    });
  });
});
