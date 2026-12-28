import {scenario} from '../harness/scenario';

export default scenario(
  'freeze-ios-ignored',
  async ({native, backgrounded}) => {
    if (!native || !backgrounded) throw new Error('freeze-ios-ignored needs ctx.native and ctx.backgrounded');
    native.crash('freeze 4');
    await new Promise(resolve => setTimeout(resolve, 5_000));
    native.crash('freeze in background');
    await backgrounded();
  },
  {runners: ['e2e'], targets: ['ios'], ownTest: true},
);
