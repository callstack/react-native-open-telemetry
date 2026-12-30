import {TEST_SESSION_TIMEOUTS} from '../../src/internal/testMode';
import {SESSION_SCOPES} from '../harness/normalize';
import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'session-events-max-lifetime',
  async ({tracer, at, native}) => {
    if (!native) throw new Error('session-events-max-lifetime needs ctx.native (TestNative)');
    const span = tracer.startSpan('app_work', {startTime: at(0)});
    await new Promise(r => setTimeout(r, TEST_SESSION_TIMEOUTS.maxLifetime + 1_000));
    native.log('test-native', 'first record of the new session', traceparentOf(span));
    span.end(at(100));
  },
  {runners: ['e2e'], targets: ['android', 'ios'], automaticScopes: SESSION_SCOPES},
);
