import {scenario} from '../harness/scenario';

export default scenario(
  'consent-crash-while-off',
  async ({native, shutdown}) => {
    if (!native || !shutdown) throw new Error('consent-crash-while-off needs ctx.native and the SDK');
    await shutdown();
    native.crash('signal');
    await new Promise(() => {});
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
