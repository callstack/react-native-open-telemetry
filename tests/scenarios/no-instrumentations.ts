import {logs, SeverityNumber} from '@opentelemetry/api';
import {LIFECYCLE_EVENTS, START_SPANS} from '../harness/normalize';
import {scenario} from '../harness/scenario';

export default scenario(
  'no-instrumentations',
  async ({tracer, getMeter, at}) => {
    tracer.startSpan('app_work', {startTime: at(0)}).end(at(10));
    logs.getLogger('verify').emit({body: 'app log', severityNumber: SeverityNumber.INFO});
    getMeter('verify').createCounter('app.orders').add(1);
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], automaticScopes: [START_SPANS, LIFECYCLE_EVENTS], ownTest: true},
);
