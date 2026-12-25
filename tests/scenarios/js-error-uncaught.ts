import {reported, scenario} from '../harness/scenario';

export default scenario(
  'js-error-uncaught',
  async () => {
    setTimeout(() => {
      throw new TypeError('uncaught');
    }, 0);
    await reported();
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
