import {ValueType} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'consent-off-then-on',
  async ({tracer, getMeter, at, echoUrl, forceFlush, enable, disable}) => {
    if (!echoUrl || !forceFlush || !enable || !disable) throw new Error('consent-off-then-on needs the SDK and ctx.echoUrl');
    const adds = getMeter('verify').createCounter('adds', {valueType: ValueType.INT});
    const record = (name: string, attributes = {}) => {
      tracer.startSpan(name, {startTime: at(0), attributes}).end(at(10));
      adds.add(1);
    };

    record('before_the_answer');
    const {traceparent = 'none'} = await (await fetch(echoUrl, {method: 'POST'})).json();
    enable();
    record('accepted', {'traceparent.while_off': traceparent});
    await forceFlush();
    record('unsent_when_withdrawn');
    disable();
    record('withdrawn');
    enable();
    record('accepted_again');
  },
  {runners: ['e2e'], ownTest: true},
);
