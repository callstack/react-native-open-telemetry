import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'global-attributes-native',
  async ({tracer, at, native, setGlobalAttributes}) => {
    if (!native || !setGlobalAttributes) throw new Error('global-attributes-native needs ctx.native and ctx.setGlobalAttributes');
    setGlobalAttributes({'app.screen.name': 'Cart'});
    tracer.startActiveSpan('js.parent', {startTime: at(0)}, span => {
      native.doWork(traceparentOf(span), at(100), at(200));
      span.end(at(300));
    });
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
