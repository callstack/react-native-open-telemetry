import {ValueType} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'consent-shutdown-flushes',
  async ({tracer, getMeter, at, forceFlush, shutdown}) => {
    if (!shutdown) throw new Error('consent-shutdown-flushes needs the SDK');
    const adds = getMeter('verify').createCounter('adds', {valueType: ValueType.INT});
    tracer.startSpan('before_shutdown', {startTime: at(0)}).end(at(10));
    adds.add(1);
    await shutdown();
    tracer.startSpan('after_shutdown', {startTime: at(20)}).end(at(30));
    adds.add(10);
    await forceFlush?.();
  },
  {runners: ['e2e'], ownTest: true},
);
