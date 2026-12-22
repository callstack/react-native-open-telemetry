import {scenario} from '../harness/scenario';

export default scenario(
  'network-fetch-js',
  async ({tracer, at, echoUrl}) => {
    if (!echoUrl) throw new Error('network-fetch-js needs ctx.echoUrl');
    await tracer.startActiveSpan('checkout', {startTime: at(0)}, async checkout => {
      const response = await fetch(echoUrl, {method: 'POST'});
      const {traceparent} = await response.json();
      tracer.startSpan('server_received', {startTime: at(10), attributes: {traceparent}}).end(at(20));
      checkout.end(at(30));
    });
  },
  {runners: ['e2e']},
);
