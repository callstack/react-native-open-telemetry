import {expect} from 'e2e';
import {bundleIdOf, expectScenario, MOBILE, test, webTest} from './harness';
import {TEST_SESSION_TIMEOUTS} from '../../src/internal/testMode';

const AWAY_MS = TEST_SESSION_TIMEOUTS.backgroundInactivityTimeout + 2_000;
const away = () => new Promise(r => setTimeout(r, AWAY_MS));

test('session-rotation', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('session-rotation', target, {app, screen, collector}, {
    afterTap: async () => {
      await expect(screen.getByTestId('waiting-background')).toBeVisible();
      await device.home();
      await away();
      const open = () => device.openApp(bundleIdOf(target));
      await open().catch(open);
    },
  });
});

webTest('web › session-rotation', {platforms: ['web']}, async ({app, screen, collector, browser, target}) => {
  const setVisibility = (state: 'hidden' | 'visible') =>
    browser.evaluate(s => {
      Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => s});
      document.dispatchEvent(new Event('visibilitychange'));
      return null;
    }, state);
  await expectScenario('session-rotation', target, {app, screen, collector}, {
    afterTap: async () => {
      await expect(screen.getByTestId('waiting-background')).toBeVisible();
      await setVisibility('hidden');
      await away();
      await setVisibility('visible');
    },
  });
});
