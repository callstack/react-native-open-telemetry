import {scenario} from '../harness/scenario';

export default scenario(
  'network-ignored-url',
  async ({tracer, at, crossOriginEchoUrl}) => {
    if (!crossOriginEchoUrl) throw new Error('network-ignored-url needs ctx.crossOriginEchoUrl');
    const response = await fetch(`${crossOriginEchoUrl}?ignored`, {method: 'POST'});
    const {traceparent = 'none'} = await response.json();
    tracer.startSpan('server_received', {startTime: at(0), attributes: {traceparent}}).end(at(10));
  },
  {runners: ['e2e']},
);
