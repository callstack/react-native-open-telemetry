import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'session-attribute',
  async ({tracer, at, native}) => {
    if (!native) throw new Error('session-attribute needs ctx.native (TestNative)');
    tracer.startActiveSpan('js.parent', {startTime: at(0)}, span => {
      native.doWork(traceparentOf(span), at(100), at(200));
      span.end(at(300));
    });
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
