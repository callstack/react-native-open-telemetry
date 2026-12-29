import {scenario} from '../harness/scenario';

export default scenario(
  'network-native-propagation-target',
  async ({tracer, at, native, echoUrl}) => {
    if (!native || !echoUrl) throw new Error('network-native-propagation-target needs ctx.native and ctx.echoUrl');
    for (const url of [echoUrl, `${echoUrl}?third-party`]) {
      const {traceparent = 'none', baggage = 'none'} = JSON.parse(await native.request(url, ''));
      tracer.startSpan('server_received', {startTime: at(0), attributes: {traceparent, baggage}}).end(at(10));
    }
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
