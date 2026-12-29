import {logs, SeverityNumber, TraceFlags} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

const numbered = (count: number) => Object.fromEntries(Array.from({length: count}, (_, i) => [`key.${i}`, i]));
const link = (n: number) => ({
  context: {traceId: '0f'.padEnd(32, `${n}`), spanId: '0f'.padEnd(16, `${n}`), traceFlags: TraceFlags.SAMPLED},
  attributes: numbered(5),
});

export default scenario(
  'limits',
  async ({tracer, at}) => {
    const span = tracer.startSpan('over_limits', {startTime: at(0), links: [link(1), link(2), link(3)]});
    span.setAttributes(numbered(12));
    for (const name of ['first', 'second', 'third']) span.addEvent(name, numbered(5), at(10));
    span.end(at(20));
    logs.getLogger('verify').emit({body: 'over limits', severityNumber: SeverityNumber.INFO, attributes: numbered(12)});
  },
  {runners: ['e2e']},
);
