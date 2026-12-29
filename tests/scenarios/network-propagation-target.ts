import {context, propagation} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'network-propagation-target',
  async ({tracer, at, crossOriginEchoUrl}) => {
    if (!crossOriginEchoUrl) throw new Error('network-propagation-target needs ctx.crossOriginEchoUrl');
    const baggageContext = propagation.setBaggage(context.active(), propagation.createBaggage({tenant: {value: 'acme'}}));
    for (const url of [crossOriginEchoUrl, `${crossOriginEchoUrl}?third-party`]) {
      const response = await context.with(baggageContext, () => fetch(url, {method: 'POST'}));
      const {traceparent = 'none', baggage = 'none'} = await response.json();
      tracer.startSpan('server_received', {startTime: at(0), attributes: {traceparent, baggage}}).end(at(10));
    }
  },
  {runners: ['e2e'], ownTest: true},
);
