import {reported, scenario} from '../harness/scenario';

export default scenario(
  'disk-signal-off',
  async ({tracer, getMeter, at}) => {
    tracer.startSpan('signal_off', {startTime: at(0)}).end(at(10));
    getMeter('verify').createCounter('signal_off').add(1);
    Promise.reject(new RangeError('signal off'));
    await reported();
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], ownTest: true},
);