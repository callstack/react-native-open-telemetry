import {logs, SeverityNumber} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'logs-off',
  async ({tracer, at}) => {
    tracer.startSpan('logs_off', {startTime: at(0)}).end(at(10));
    logs.getLogger('verify').emit({body: 'dropped', severityNumber: SeverityNumber.INFO});
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare', 'web'], ownTest: true},
);
