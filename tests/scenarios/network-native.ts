import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'network-native',
  async ({tracer, at, native, echoUrl}) => {
    if (!native || !echoUrl) throw new Error('network-native needs ctx.native and ctx.echoUrl');
    const checkout = tracer.startSpan('checkout', {startTime: at(0)});
    const nativeWork = native.doWork(traceparentOf(checkout), at(10), at(20));
    const {traceparent} = JSON.parse(await native.request(echoUrl, nativeWork));
    tracer.startSpan('server_received', {startTime: at(30), attributes: {traceparent}}).end(at(40));
    checkout.end(at(50));
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
