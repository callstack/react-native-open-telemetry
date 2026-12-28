import {scenario} from '../harness/scenario';

export default scenario(
  'consent-shutdown-native',
  async ({native, at, shutdown}) => {
    if (!native || !shutdown) throw new Error('consent-shutdown-native needs ctx.native and the SDK');
    native.doWork('', at(0), at(10));
    native.count('test-native', 'work', 1, {});
    await shutdown();
    native.doWork('', at(100), at(110));
    native.count('test-native', 'work', 1, {});
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
