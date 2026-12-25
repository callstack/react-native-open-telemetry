import {wrapTracer} from '@opentelemetry/api/experimental';
import {LIVE_CLOCK} from '../harness/normalize';
import {scenario} from '../harness/scenario';

export default scenario('with-active-span', async ({getTracer, at}) => {
  const tracer = wrapTracer(getTracer(LIVE_CLOCK));
  const startTime = at(0);
  const step = (name: string) =>
    tracer.withActiveSpan(name, {startTime}, async () => {
      await null;
      tracer.startSpan(`${name}.child`, {startTime}).end();
    });
  await tracer.withActiveSpan('checkout', {startTime}, async () => {
    await Promise.all([step('charge_card'), step('save_order')]);
    await step('send_receipt');
  });
  await tracer
    .withActiveSpan('refund', {startTime}, async () => {
      await step('find_payment');
      throw new RangeError('declined');
    })
    .catch(() => tracer.startSpan('after_refund', {startTime}).end());
});
