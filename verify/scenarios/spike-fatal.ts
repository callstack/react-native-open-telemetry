import {scenario} from '../harness/scenario';

export default scenario(
  'spike-fatal',
  async ({tracer}) => {
    tracer.startSpan('before-crash').end();
    setTimeout(() => {
      throw new TypeError('spike-fatal');
    }, 0);
    await new Promise(() => {});
  },
  {runners: [], targets: ['android', 'ios']},
);
