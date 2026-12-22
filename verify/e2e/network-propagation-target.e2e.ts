import {anyTargetWith, expectScenario} from './harness';

for (const name of ['network-propagation-target', 'network-native-propagation-target'])
  anyTargetWith(name, {'propagate-urls': '*:4352/echo'}, async ({launch, target, ...fixtures}) => {
    await expectScenario(name, target, fixtures, target.endsWith('-bare') ? {launch} : {});
  });
