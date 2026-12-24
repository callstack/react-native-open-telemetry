import {expectScenario, test, withLaunchOptions} from './fixtures';

for (const name of ['network-propagation-target', 'network-native-propagation-target'])
  test(name, async ({app, screen, collector, target, device, browser}) => {
    await withLaunchOptions({device, browser}, target, {'propagate-urls': '*:4318/echo'}, launch =>
      expectScenario(name, target, {app, screen, collector}, target.endsWith('-bare') ? {launch} : {}),
    );
  });
