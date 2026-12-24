import {scenario} from '../harness/scenario';

export default scenario(
  'network-propagation-target',
  async ({tracer, at, crossOriginEchoUrl}) => {
    if (!crossOriginEchoUrl) throw new Error('network-propagation-target needs ctx.crossOriginEchoUrl');
    for (const url of [crossOriginEchoUrl, `${crossOriginEchoUrl}?third-party`]) {
      const response = await fetch(url, {method: 'POST'});
      const {traceparent = 'none'} = await response.json();
      tracer.startSpan('server_received', {startTime: at(0), attributes: {traceparent}}).end(at(10));
    }
  },
  {runners: ['e2e'], ownTest: true},
);
