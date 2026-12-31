import {createTraceState, TraceFlags} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'invalid-trace-state',
  async ({tracer, at}) => {
    const context = {traceId: '0f'.padEnd(32, '1'), spanId: '0f'.padEnd(16, '2'), traceFlags: TraceFlags.SAMPLED};
    tracer
      .startSpan('linked', {startTime: at(0), links: [{context: {...context, traceState: createTraceState('vendor=abc').set('k', 'a,b')}}]})
      .end(at(10));
  },
  {runners: ['e2e'], targets: ['android']},
);
