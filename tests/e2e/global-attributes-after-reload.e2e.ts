import {expect} from 'e2e';
import {expectScenario, MOBILE, test} from './fixtures';

test('global-attributes-after-reload', {platforms: MOBILE}, async ({app, screen, collector, target}) => {
  await expectScenario('global-attributes-after-reload', target, {app, screen, collector}, {
    launch: async () => {
      await app.restart();
      await screen.getByTestId('set-global').tap();
      await expect(screen.getByTestId('global-set')).toBeVisible();
      await screen.getByTestId('reload').tap();
      await expect(screen.getByTestId('global-set')).toBeHidden({timeout: 15_000});
    },
  });
});
