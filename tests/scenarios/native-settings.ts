import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'native-settings',
  async ({tracer, at, native, echoUrl}) => {
    if (!native || !echoUrl) throw new Error('native-settings needs ctx.native and ctx.echoUrl');
    native.doNestedWork('noise', at(0), at(10));
    native.doNestedWork('kept', at(0), at(10));
    const js = tracer.startSpan('js', {startTime: at(20)});
    native.log('shop.native', 'noise', traceparentOf(js));
    native.log('shop.native', 'kept', traceparentOf(js));
    for (const counter of ['taps', 'noise', 'untouched']) {
      native.count('shop.native', counter, 1, {screen: 'home', user: 'a'});
      native.count('shop.native', counter, 2, {screen: 'home', user: 'b'});
    }
    const headers = JSON.parse(await native.request(echoUrl, traceparentOf(js)));
    tracer.startSpan('server_received', {startTime: at(30), attributes: headers}).end(at(40));
    js.end(at(50));
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], ownTest: true},
);
