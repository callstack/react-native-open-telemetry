import {anyTargetWith, appExit, expectScenario, MOBILE, test} from './harness';

for (const name of ['js-error-uncaught', 'js-error-render', 'press-throws'])
  test(name, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await expectScenario(name, target, {app, screen, collector}, {crashes: true, afterDone: () => appExit(device, target)});
  });

const NOT_SAMPLED = {session: {'session-sample-ratio': '0'}, trace: {'trace-ratio': '0'}};

for (const [by, options] of Object.entries(NOT_SAMPLED))
  anyTargetWith(`js-error-uncaught not sampled by ${by}`, options, async ({launch, target, device, ...fixtures}) => {
    test.skip(target.endsWith('-expo'), 'the Expo app takes no launch options');
    if (!device) return expectScenario('js-error-uncaught-web', target, fixtures, {launch});
    await expectScenario('js-error-uncaught', target, fixtures, {launch, crashes: true, afterDone: () => appExit(device, target)});
  });
