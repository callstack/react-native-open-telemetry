import {logs, SeverityNumber} from '@opentelemetry/api';
import {LIFECYCLE_EVENTS, SESSION_SCOPES, START_SPANS} from '../harness/normalize';
import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'no-instrumentations',
  async ({tracer, getMeter, at, native}) => {
    const span = tracer.startSpan('app_work', {startTime: at(0)});
    native!.doWork(traceparentOf(span), at(2), at(8));
    span.end(at(10));
    logs.getLogger('verify').emit({body: 'app log', severityNumber: SeverityNumber.INFO});
    getMeter('verify').createCounter('app.orders').add(1);
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], automaticScopes: [START_SPANS, LIFECYCLE_EVENTS, ...SESSION_SCOPES], ownTest: true},
);
