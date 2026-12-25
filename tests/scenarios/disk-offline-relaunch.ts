import {reported, scenario} from '../harness/scenario';

export default scenario(
  'disk-offline-relaunch',
  async ({tracer, getMeter, at, native, backgrounded}) => {
    if (!native || !backgrounded) throw new Error('disk-offline-relaunch needs ctx.native and ctx.backgrounded');
    await backgrounded();
    tracer.startSpan('offline', {startTime: at(0)}).end(at(10));
    getMeter('verify').createCounter('offline').add(1);
    native.count('test-native', 'offline', 1, {});
    Promise.reject(new RangeError('offline'));
    await reported();
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
