import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'logs-native',
  async ({tracer, native, at}) => {
    if (!native) throw new Error('logs-native needs ctx.native');
    const root = tracer.startSpan('logged_native', {startTime: at(0)});
    native.log('shop.native', 'saved from native code', traceparentOf(root));
    root.end(at(10));
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
