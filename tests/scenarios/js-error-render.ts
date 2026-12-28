import {scenario} from '../harness/scenario';

export default scenario(
  'js-error-render',
  async ({renderCrash}) => renderCrash?.('uncaught'),
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
