import {scenario} from '../harness/scenario';

export default scenario(
  'consent-shutdown-traces-only',
  async ({tracer, at, shutdown}) => {
    if (!shutdown) throw new Error('consent-shutdown-traces-only needs the SDK');
    tracer.startSpan('before_shutdown', {startTime: at(0)}).end(at(10));
    await shutdown();
    tracer.startSpan('after_shutdown', {startTime: at(20)}).end(at(30));
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], ownTest: true},
);
