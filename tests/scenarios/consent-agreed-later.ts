import {metrics, trace, ValueType} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'consent-agreed-later',
  async ({at, startSdk}) => {
    if (!startSdk) throw new Error('consent-agreed-later needs the SDK');
    const tracer = trace.getTracer('verify');
    tracer.startSpan('before_agreeing', {startTime: at(0)}).end(at(10));
    const {forceFlush} = startSdk();
    tracer.startSpan('after_agreeing', {startTime: at(20)}).end(at(30));
    metrics.getMeter('verify').createCounter('adds', {valueType: ValueType.INT}).add(1);
    await forceFlush();
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare', 'web'], ownTest: true},
);
