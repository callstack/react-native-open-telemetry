import {scenario} from '../harness/scenario';

export default scenario(
  'freeze-android',
  async ({native, backgrounded}) => {
    native!.crash('freeze');
    await backgrounded!();
  },
  {runners: ['e2e'], targets: ['android'], ownTest: true},
);
