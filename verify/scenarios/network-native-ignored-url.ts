import {scenario} from '../harness/scenario';

export default scenario(
  'network-native-ignored-url',
  async ({tracer, at, native, echoUrl}) => {
    if (!native || !echoUrl) throw new Error('network-native-ignored-url needs ctx.native and ctx.echoUrl');
    const {traceparent = 'none'} = JSON.parse(await native.request(`${echoUrl}?ignored`, ''));
    tracer.startSpan('server_received', {startTime: at(0), attributes: {traceparent}}).end(at(10));
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
