import {anyTargetWith, expectScenario} from './harness';

anyTargetWith('network-propagation-target', {'propagate-urls': '*:4318/echo'}, async ({launch, target, ...fixtures}) => {
  await expectScenario('network-propagation-target', target, fixtures, target.endsWith('-bare') ? {launch} : {});
});
