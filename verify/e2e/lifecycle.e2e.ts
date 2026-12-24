import {expect} from 'e2e';
import {away, expectScenario, goAwayAndBack, MOBILE, test, until} from './harness';

test('lifecycle-background-foreground', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('lifecycle-background-foreground', target, {app, screen, collector}, {
    afterTap: () =>
      goAwayAndBack(device, screen, target, async () => {
        await away();
        if (!(await until(() => collector.includes('"background"'), 15_000))) throw new Error('the background event was not sent within 15 s');
      }),
  });
});

for (const name of ['app-start-cold', 'app-start-cold-ios'])
  test(name, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await expectScenario(name, target, {app, screen, collector}, {afterTap: () => goAwayAndBack(device, screen, target)});
  });

test('app-start-cold-js-init', {platforms: MOBILE}, async ({app, screen, collector, target}) => {
  await expectScenario('app-start-cold-js-init', target, {app, screen, collector}, {
    afterDone: async () => {
      await screen.getByTestId('reload').tap();
      await expect(screen.getByTestId('scenario-done')).toBeHidden({timeout: 15_000});
      const button = screen.getByTestId('scenario-app-start-cold-js-init');
      await screen.scrollUntilVisible(button);
      await button.tap();
      await expect(screen.getByTestId('scenario-done')).toBeVisible();
    },
  });
});
