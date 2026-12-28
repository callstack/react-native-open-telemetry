import {logs} from '@opentelemetry/api';
import {reported, scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'drop-noise',
  async ({tracer, at, native}) => {
    tracer.startActiveSpan('noise', {startTime: at(0)}, span => {
      tracer.startSpan('noise.child', {startTime: at(10)}).end(at(20));
      native?.doWork(traceparentOf(span), at(10), at(20));
      span.end(at(30));
    });
    tracer.startSpan('kept', {startTime: at(40)}).end(at(50));
    void Promise.reject(new TypeError('noise'));
    await reported();
    logs.getLogger('shop').emit({body: 'kept'});
  },
  {runners: ['e2e']},
);
