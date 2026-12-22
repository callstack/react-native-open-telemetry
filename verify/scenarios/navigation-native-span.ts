import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'navigation-native-span',
  async ({tracer, at, native, navigation}) => {
    if (!native || !navigation) throw new Error('navigation-native-span needs ctx.native and ctx.navigation');
    navigation.track();
    await navigation.open();
    tracer.startActiveSpan('js.parent', {startTime: at(0)}, span => {
      native.doWork(traceparentOf(span), at(100), at(200));
      span.end(at(300));
    });
    await navigation.back();
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare']},
);
