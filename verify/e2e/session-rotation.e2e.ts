import {expect} from 'e2e';
import {away, expectScenario, goAwayAndBack, MOBILE, test, webTest} from './harness';

test('session-rotation', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('session-rotation', target, {app, screen, collector}, {
    afterTap: () => goAwayAndBack(device, screen, target),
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
