import {reported, scenario} from '../harness/scenario';

export default scenario(
  'consent-shutdown-offline-restart',
  async ({tracer, getMeter, at, native, shutdown}) => {
    if (!native || !shutdown) throw new Error('consent-shutdown-offline-restart needs ctx.native and the SDK');
    tracer.startSpan('offline', {startTime: at(0)}).end(at(10));
    getMeter('verify').createCounter('offline').add(1);
    native.count('test-native', 'offline', 1, {});
    await shutdown();
    await reported();
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
