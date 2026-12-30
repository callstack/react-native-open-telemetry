import {expect} from 'e2e';
import {appExit, DUPLICATE_OR_LEFTOVER_MS, expectScenario, MOBILE, storedFiles, test, wait, withLaunchOptions} from './fixtures';

test('consent-agreed-later', async ({app, screen, collector, target, device, browser}) => {
  await withLaunchOptions({device, browser}, target, {start: 'later'}, launch =>
    expectScenario('consent-agreed-later', target, {app, screen, collector}, {launch}));
});

test('consent-shutdown-flushes', async ({app, screen, collector, target}) => {
  await expectScenario('consent-shutdown-flushes', target, {app, screen, collector});
});

test('consent-shutdown-traces-only', {platforms: MOBILE}, async ({app, screen, collector, target, device}) => {
  await withLaunchOptions({device}, target, {metrics: 'off', logs: 'off'}, launch =>
    expectScenario('consent-shutdown-traces-only', target, {app, screen, collector}, {launch}));
});

test('consent-shutdown-native', {platforms: MOBILE}, async ({app, screen, collector, target}) => {
  await expectScenario('consent-shutdown-native', target, {app, screen, collector});
});

test('consent-crash-while-off', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('consent-crash-while-off', target, {app, screen, collector}, {
    afterTap: async () => {
      await appExit(device, target);
      expect(storedFiles(device, target)).toEqual([]);
      await app.restart();
      await screen.scrollUntilVisible(screen.getByTestId('scenario-handoff-basic'));
      await screen.getByTestId('scenario-handoff-basic').tap();
    },
    afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS),
  });
});

test('consent-shutdown-offline-restart', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('consent-shutdown-offline-restart', target, {app, screen, collector}, {
    afterBegin: () => collector.refuse(503, Infinity),
    afterDone: async () => {
      expect(storedFiles(device, target)).toEqual([]);
      await collector.refuse(503, 0);
      await app.restart();
      await wait(DUPLICATE_OR_LEFTOVER_MS);
      expect(await collector.received()).toBe(0);
    },
  });
});
