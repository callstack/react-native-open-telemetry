import {reported, scenario} from '../harness/scenario';

export default scenario(
  'js-error-render-caught',
  async ({renderCrash}) => {
    renderCrash?.('caught');
    await reported();
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
