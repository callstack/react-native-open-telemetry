import {reported, scenario} from '../harness/scenario';

const SMALL_BATCH_BYTES = 220_000;
const SMALL_BATCHES = 50;
const SMALL_BATCHES_PER_FLUSH = 10;
const LARGE_BATCH_BYTES = 3_900_000;
const LARGE_BATCHES = 8;

export default scenario(
  'disk-size-limit-mixed',
  async ({forceFlush}) => {
    if (!forceFlush) throw new Error('disk-size-limit-mixed needs ctx.forceFlush');
    for (let n = 1; n <= SMALL_BATCHES; n++) {
      const error = new RangeError(`small ${n}`);
      error.stack = 'x'.repeat(SMALL_BATCH_BYTES);
      Promise.reject(error);
      await reported();
      if (n % SMALL_BATCHES_PER_FLUSH === 0) await forceFlush();
    }
    for (let n = 1; n <= LARGE_BATCHES; n++) {
      const error = new RangeError(`large ${n}`);
      error.stack = 'x'.repeat(LARGE_BATCH_BYTES);
      Promise.reject(error);
      await reported();
      await forceFlush();
    }
  },
  {runners: ['e2e'], targets: ['android-bare'], ownTest: true},
);