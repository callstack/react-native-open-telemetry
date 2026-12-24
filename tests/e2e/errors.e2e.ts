import {appExit, expectScenario, MOBILE, test, withLaunchOptions} from './fixtures';

for (const name of ['js-error-uncaught', 'js-error-render', 'press-throws'])
  test(name, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await expectScenario(name, target, {app, screen, collector}, {crashes: true, afterDone: () => appExit(device, target)});
  });

const NOT_SAMPLED = {session: {'session-sample-ratio': '0'}, trace: {'trace-ratio': '0'}};

for (const [by, options] of Object.entries(NOT_SAMPLED))
  test(`js-error-uncaught not sampled by ${by}`, async ({app, screen, collector, target, device, browser}) => {
    test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
    await withLaunchOptions({device, browser}, target, options, launch =>
      device
        ? expectScenario('js-error-uncaught', target, {app, screen, collector}, {launch, crashes: true, afterDone: () => appExit(device, target)})
        : expectScenario('js-error-uncaught-web', target, {app, screen, collector}, {launch}),
    );
  });
