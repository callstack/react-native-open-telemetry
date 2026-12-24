import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'global-attributes-after-reload',
  async ({tracer, at, native}) => {
    if (!native) throw new Error('global-attributes-after-reload needs ctx.native (TestNative)');
    tracer.startActiveSpan('js.after_reload', {startTime: at(0)}, span => {
      native.doWork(traceparentOf(span), at(100), at(200));
      span.end(at(300));
    });
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
