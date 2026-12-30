import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'native-limits',
  async ({tracer, at, native, setGlobalAttributes}) => {
    if (!native || !setGlobalAttributes) throw new Error('native-limits needs a device');
    native.doNestedWork('over_limits', at(0), at(10));
    const js = tracer.startSpan('js', {startTime: at(20)});
    setGlobalAttributes({note: 'x'.repeat(50)});
    native.log('shop.native', 'over limits', traceparentOf(js));
    setGlobalAttributes({note: null});
    js.end(at(30));
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], ownTest: true},
);
