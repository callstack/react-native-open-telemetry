import {reported, scenario} from '../harness/scenario';

const BATCH_BYTES = 3_200_000;

export default scenario(
  'disk-size-limit',
  async ({forceFlush}) => {
    if (!forceFlush) throw new Error('disk-size-limit needs ctx.forceFlush');
    for (const batch of [1, 2, 3, 4, 5]) {
      const error = new RangeError(`batch ${batch}`);
      error.stack = 'x'.repeat(BATCH_BYTES);
      Promise.reject(error);
      await reported();
      await forceFlush();
    }
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], ownTest: true},
);
