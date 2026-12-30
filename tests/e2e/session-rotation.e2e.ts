import type {Browser} from '@e2e-dev/web';
import {expect, type Screen} from 'e2e';
import {away, expectScenario, goAwayAndBack, MOBILE, tapFlush, test} from './fixtures';

async function hidePageAndBack(browser: Browser, screen: Screen) {
  const setVisibility = (state: 'hidden' | 'visible') =>
    browser.evaluate(s => {
      Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => s});
      document.dispatchEvent(new Event('visibilitychange'));
      return null;
    }, state);
  await expect(screen.getByTestId('waiting-background')).toBeVisible();
  await setVisibility('hidden');
  await away();
  await setVisibility('visible');
}

test('session-rotation', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('session-rotation', target, {app, screen, collector}, {
    afterTap: () => goAwayAndBack(device, screen, target),
  });
});

test('web › session-rotation', {platforms: ['web']}, async ({app, screen, collector, browser, target}) => {
  await expectScenario('session-rotation', target, {app, screen, collector}, {
    afterTap: () => hidePageAndBack(browser, screen),
  });
});

test('session-events', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('session-events', target, {app, screen, collector}, {
    afterTap: () => goAwayAndBack(device, screen, target),
    afterDone: async () => {
      await screen.getByTestId('reload').tap();
      await expect(screen.getByTestId('scenario-done')).toBeHidden({timeout: 15_000});
      await tapFlush(screen, 1);
    },
  });
});

test('web › session-events', {platforms: ['web']}, async ({app, screen, collector, browser, target}) => {
  await expectScenario('session-events', target, {app, screen, collector}, {
    afterTap: () => hidePageAndBack(browser, screen),
    afterDone: async () => {
      await browser.goto('/');
      await expect(screen.getByTestId('scenario-done')).toBeHidden({timeout: 15_000});
      await tapFlush(screen, 1);
    },
  });
});
