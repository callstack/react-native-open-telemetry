import {existsSync, readdirSync} from 'node:fs';
import path from 'node:path';
import type {Device} from '@e2e-dev/mobile';
import {expect, type App} from 'e2e';
import {appData, appExit, DUPLICATE_OR_LEFTOVER_MS, expectScenario, goAwayAndBack, inStorage, MOBILE, platformOf, test, wait, withLaunchOptions} from './fixtures';

const OFF = {enabled: 'off'};

async function unanswered(app: App, target: string, body: () => Promise<void>) {
  if (platformOf(target) === 'web') return body();
  await app.clearState();
  try {
    await body();
  } finally {
    await app.clearState();
  }
}

test('consent-off-then-on', async ({app, screen, collector, target, device, browser}) => {
  test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
  await unanswered(app, target, () =>
    withLaunchOptions({device, browser}, target, OFF, launch => expectScenario('consent-off-then-on', target, {app, screen, collector}, {launch})),
  );
});

for (const [title, scenario, options] of [
  ['consent-native', 'consent-native', OFF],
  ['consent-declined-before-start', 'consent-native', {'declined-before-start': 'on'}],
  ['consent-accepted-at-launch', 'consent-accepted-at-launch', {...OFF, 'accepted-at-launch': 'on'}],
] as const)
  test(title, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
    await unanswered(app, target, () =>
      withLaunchOptions({device}, target, options, launch => expectScenario(scenario, target, {app, screen, collector}, {launch})),
    );
  });

test('consent-declined-remembered', async ({app, screen, collector, target}) => {
  await unanswered(app, target, async () => {
    await app.restart();
    await screen.getByTestId('consent-off').tap();
    await expectScenario('consent-off-then-on', target, {app, screen, collector});
  });
});

test('consent-withdrawn-offline', async ({app, screen, collector, target}) => {
  await unanswered(app, target, () =>
    expectScenario('consent-withdrawn-offline', target, {app, screen, collector}, {
      afterBegin: () => collector.refuse(503, Infinity),
      afterDone: async () => {
        await collector.refuse(503, 0);
        await wait(DUPLICATE_OR_LEFTOVER_MS);
        await app.restart();
        await wait(DUPLICATE_OR_LEFTOVER_MS);
      },
    }),
  );
});

test('consent-accepted-remembered', async ({app, screen, collector, target, device, browser}) => {
  test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
  await unanswered(app, target, () =>
    withLaunchOptions({device, browser}, target, OFF, async launch => {
      await launch();
      await screen.getByTestId('consent-on').tap();
      if (!device) return expectScenario('handoff-basic', target, {app, screen, collector}, {launch});
      await expectScenario(platformOf(target) === 'ios' ? 'app-start-cold-ios' : 'app-start-cold', target, {app, screen, collector}, {
        launch,
        afterTap: () => goAwayAndBack(device, screen, target),
      });
    }),
  );
});

const storedCrashes = (device: Device, target: string) => {
  if (platformOf(target) === 'android') return inStorage(device, target, 'find . -type f').split('\n').filter(Boolean);
  const reports = path.join(appData(device, target), 'Library/Caches/opentelemetry/crashes/Reports');
  expect(existsSync(reports)).toBe(true);
  return readdirSync(reports).filter(file => file.endsWith('.json'));
};

test('consent-crash-while-off', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await unanswered(app, target, () =>
    expectScenario('consent-crash-while-off', target, {app, screen, collector}, {
      afterTap: async () => {
        await appExit(device, target);
        expect(storedCrashes(device, target)).toEqual([]);
        await app.restart();
        await screen.getByTestId('consent-on').tap();
        await screen.getByTestId('scenario-handoff-basic').tap();
      },
      afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS),
    }),
  );
});
