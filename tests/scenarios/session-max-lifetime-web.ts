import {scenario} from '../harness/scenario';
import {TEST_SESSION_TIMEOUTS} from '../../src/internal/testMode';

export default scenario(
  'session-max-lifetime-web',
  async ({tracer, at}) => {
    tracer.startSpan('js.before', {startTime: at(0)}).end(at(100));
    await new Promise(r => setTimeout(r, TEST_SESSION_TIMEOUTS.maxLifetime + 1_000));
    tracer.startSpan('js.after', {startTime: at(200)}).end(at(300));
  },
  {runners: ['e2e'], targets: ['web']},
);
