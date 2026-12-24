import {scenario, traceparentOf} from '../harness/scenario';
import {TEST_SESSION_TIMEOUTS} from '../../src/internal/testMode';

export default scenario(
  'session-max-lifetime',
  async ({tracer, at, native}) => {
    if (!native) throw new Error('session-max-lifetime needs ctx.native (TestNative)');
    tracer.startSpan('js.before', {startTime: at(0)}).end(at(100));
    await new Promise(r => setTimeout(r, TEST_SESSION_TIMEOUTS.maxLifetime + 1_000));
    tracer.startActiveSpan('js.after', {startTime: at(200)}, span => {
      native.doWork(traceparentOf(span), at(300), at(400));
      span.end(at(500));
    });
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
