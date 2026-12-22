import {scenario} from '../harness/scenario';

export default scenario(
  'network-native-error',
  async ({native, echoUrl}) => {
    if (!native || !echoUrl) throw new Error('network-native-error needs ctx.native and ctx.echoUrl');
    await native.request(echoUrl.replace('/echo', '/missing'), '');
    await native.request('http://localhost:1/refused', '').catch(() => {});
  },
  {runners: ['e2e'], targets: ['ios']},
);
