import {scenario} from '../harness/scenario';

export default scenario(
  'consent-crash-while-off',
  async ({native, disable}) => {
    if (!native || !disable) throw new Error('consent-crash-while-off needs ctx.native and the SDK');
    disable();
    native.crash('signal');
    await new Promise(() => {});
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
