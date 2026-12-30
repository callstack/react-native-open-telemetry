import {expect} from 'e2e';
import {away, expectScenario, goAwayAndBack, MOBILE, test, withLaunchOptions} from './fixtures';

test('lifecycle-background-foreground', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('lifecycle-background-foreground', target, {app, screen, collector}, {
    afterTap: () =>
      goAwayAndBack(device, screen, target, async () => {
        await away();
        await expect.poll(() => collector.includes('"background"'), {timeout: 15_000}).toBe(true);
      }),
  });
});

for (const name of ['app-start-cold', 'app-start-cold-ios'])
  for (const [title, options] of [[name, {}], [`${name} with a sampler that reads attributes`, {sampler: 'no-cold-start'}]] as const)
    test(title, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
      await withLaunchOptions({device}, target, options, launch =>
        expectScenario(name, target, {app, screen, collector}, {launch, afterTap: () => goAwayAndBack(device, screen, target)}));
    });

test('app-start-cold-js-init', {platforms: MOBILE}, async ({app, screen, collector, target}) => {
  await expectScenario('app-start-cold-js-init', target, {app, screen, collector}, {
    afterDone: async () => {
      await screen.getByTestId('reload').tap();
      await expect(screen.getByTestId('scenario-done')).toBeHidden({timeout: 15_000});
      await screen.scrollTo('top');
      const button = screen.getByTestId('scenario-app-start-cold-js-init');
      await screen.scrollUntilVisible(button);
      await button.tap();
      await expect(screen.getByTestId('scenario-done')).toBeVisible();
    },
  });
});
