import {scenario} from '../harness/scenario';

export default scenario(
  'metrics-off',
  async ({tracer, getMeter, at, native}) => {
    tracer.startSpan('metrics_off', {startTime: at(0)}).end(at(10));
    getMeter('verify').createCounter('dropped').add(1);
    native?.count('verify', 'dropped.native', 1, {});
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare', 'web'], ownTest: true},
);
