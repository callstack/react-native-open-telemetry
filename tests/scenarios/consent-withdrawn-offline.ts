import {reported, scenario} from '../harness/scenario';

export default scenario(
  'consent-withdrawn-offline',
  async ({tracer, getMeter, at, native, forceFlush, enable, disable}) => {
    if (!forceFlush || !enable || !disable) throw new Error('consent-withdrawn-offline needs the SDK');
    tracer.startSpan('offline', {startTime: at(0)}).end(at(10));
    native?.doWork('', at(20), at(30));
    Promise.reject(new RangeError('offline'));
    await reported();
    forceFlush().catch(() => {});
    await reported();
    tracer.startSpan('queued', {startTime: at(40)}).end(at(50));
    disable();
    getMeter('verify').createCounter('withdrawn').add(1);
    enable();
  },
  {runners: ['e2e'], ownTest: true},
);
