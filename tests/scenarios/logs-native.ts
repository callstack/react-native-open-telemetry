import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'logs-native',
  async ({tracer, native, setGlobalAttributes, at}) => {
    if (!native || !setGlobalAttributes) throw new Error('logs-native needs a device');
    const root = tracer.startSpan('logged_native', {startTime: at(0)});
    setGlobalAttributes({'order.id': 'global', 'user.tier': 'pro'});
    native.log('shop.native', 'saved from native code', traceparentOf(root));
    setGlobalAttributes({'order.id': null, 'user.tier': null});
    root.end(at(10));
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
