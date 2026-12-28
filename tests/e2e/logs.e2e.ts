import {expectScenario, test, withLaunchOptions} from './fixtures';

test('logs-off', async ({app, screen, collector, target, device, browser}) => {
  await withLaunchOptions({device, browser}, target, {logs: 'off'}, launch =>
    expectScenario('logs-off', target, {app, screen, collector}, {launch}),
  );
});
