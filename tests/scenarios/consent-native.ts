import {scenario} from '../harness/scenario';

export default scenario(
  'consent-native',
  async ({tracer, at, native, echoUrl, enable, disable}) => {
    if (!native || !echoUrl || !enable || !disable) throw new Error('consent-native needs ctx.native, ctx.echoUrl and the SDK');
    const record = (us: number) => {
      native.doWork('', at(us), at(us + 10));
      native.count('test-native', 'work', 1, {});
    };
    record(0);
    const {traceparent = 'none'} = JSON.parse(await native.request(echoUrl, ''));
    enable();
    tracer.startSpan('accepted', {startTime: at(100), attributes: {'traceparent.while_off': traceparent}}).end(at(110));
    record(200);
    disable();
    record(300);
    enable();
    record(400);
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
