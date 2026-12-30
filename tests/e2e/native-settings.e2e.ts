import {expect} from 'e2e';
import {appExit, DUPLICATE_OR_LEFTOVER_MS, expectScenario, MOBILE, platformOf, storedFiles, test, wait, withLaunchOptions} from './fixtures';

const SETTINGS = {'native-settings': 'on'};

for (const [name, options] of [['native-settings', SETTINGS], ['native-limits', {'native-limits': 'on'}]] as const)
  test(name, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await withLaunchOptions({device}, target, options, launch => expectScenario(name, target, {app, screen, collector}, {launch}));
  });

for (const name of ['crash-android-changed', 'crash-ios-changed'])
  test(name, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await withLaunchOptions({device}, target, SETTINGS, launch =>
      expectScenario(name, target, {app, screen, collector}, {
        launch,
        afterTap: async () => {
          await appExit(device, target);
          await launch();
        },
        crashes: true,
        afterDone: () => wait(DUPLICATE_OR_LEFTOVER_MS),
      }),
    );
  });

for (const [name, isStoredCrash] of [['crash-android-dropped', /crashes/], ['crash-android-cpp-dropped', /launches/], ['crash-ios-dropped', /report.*\.json/],
  ['crash-android-poison', /crashes/], ['crash-ios-poison', /report.*\.json/]] as const)
  test(name, {platforms: MOBILE}, async ({screen, collector, device, target}) => {
    test.skip(!name.startsWith(`crash-${platformOf(target)}`) || !target.endsWith('-bare'), `${name} does not run on ${target}`);
    const stored = () => storedFiles(device, target).filter(file => isStoredCrash.test(file)).sort();
    await withLaunchOptions({device}, target, SETTINGS, async launch => {
      await launch();
      await collector.begin(name);
      const button = screen.getByTestId(`scenario-${name}`);
      await screen.scrollUntilVisible(button);
      await button.tap();
      await appExit(device, target);
      const crash = stored().at(-1)!;
      expect(crash).toBeDefined();
      await launch();
      if (name === 'crash-ios-poison') {
        await appExit(device, target);
        await launch();
      }
      await expect.poll(stored, {timeout: 15_000}).not.toContain(crash);
      await wait(DUPLICATE_OR_LEFTOVER_MS);
      expect(await collector.received()).toBe(0);
      await expect(screen.getByTestId('flush')).toBeVisible();
      await collector.end();
    });
  });
