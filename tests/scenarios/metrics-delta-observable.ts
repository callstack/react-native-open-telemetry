import {scenario} from '../harness/scenario';

export default scenario(
  'metrics-delta-observable',
  async ({forceFlush}) => {
    await forceFlush!();
    await forceFlush!();
  },
  {runners: ['e2e'], targets: ['ios-bare'], ownTest: true},
);
