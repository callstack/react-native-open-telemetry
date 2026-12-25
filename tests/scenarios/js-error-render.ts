import {scenario} from '../harness/scenario';

export default scenario(
  'js-error-render',
  async ({renderCrash}) => renderCrash?.(),
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
