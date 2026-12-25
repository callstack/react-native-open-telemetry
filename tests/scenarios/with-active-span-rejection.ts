import {wrapTracer} from '@opentelemetry/api/experimental';
import {LIVE_CLOCK} from '../harness/normalize';
import {reported, scenario} from '../harness/scenario';

export default scenario(
  'with-active-span-rejection',
  async ({getTracer, at}) => {
    wrapTracer(getTracer(LIVE_CLOCK)).withActiveSpan('pay', {startTime: at(0)}, async () => {
      await null;
      throw new RangeError('declined');
    });
    await reported();
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
