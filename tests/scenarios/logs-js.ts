import {context, logs, ROOT_CONTEXT, SeverityNumber, trace} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'logs-js',
  async ({tracer, at}) => {
    const saved = logs.getLogger('shop.logs', '1.2.0');
    const other = logs.getLogger('shop.other');
    const root = tracer.startSpan('logged_work', {startTime: at(0)});
    await context.with(trace.setSpan(ROOT_CONTEXT, root), async () => {
      saved.emit({body: 'order saved', severityNumber: SeverityNumber.INFO, severityText: 'notice', attributes: {'order.id': 'o-1'}});
      saved.emit({body: 42, severityNumber: SeverityNumber.WARN, eventName: 'checkout.slow'});
      saved.emit({body: {order: {tags: ['a', 7, 1.5]}}, severityNumber: SeverityNumber.ERROR, attributes: {retry: true}});
    });
    other.emit({body: 'outside the span'});
    root.end(at(10));
  },
  {runners: ['e2e']},
);
