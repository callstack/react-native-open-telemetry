import {scenario} from '../harness/scenario';

export default scenario(
  'logs-native',
  async ({native}) => {
    if (!native) throw new Error('logs-native needs ctx.native');
    native.log('shop.native', 'saved from native code');
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);