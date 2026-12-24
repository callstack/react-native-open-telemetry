import {scenario} from '../harness/scenario';

export default scenario(
  'crash-android-next-launch',
  async ({native, backgrounded}) => {
    await backgrounded!();
    native!.crash('crash');
    await new Promise(() => {});
  },
  {runners: ['e2e'], targets: ['android'], ownTest: true},
);
