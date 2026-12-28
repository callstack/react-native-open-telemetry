import {scenario} from '../harness/scenario';

export default scenario(
  'consent-shutdown-native',
  async ({native, at, shutdown}) => {
    if (!native || !shutdown) throw new Error('consent-shutdown-native needs ctx.native and the SDK');
    const work = native.doWork('', at(0), at(10));
    native.log('test-native', 'before shutdown', work);
    native.count('test-native', 'work', 1, {});
    await shutdown();
    native.doWork('', at(100), at(110));
    native.log('test-native', 'after shutdown', work);
    native.count('test-native', 'work', 1, {});
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
