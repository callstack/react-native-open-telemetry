import {scenario} from '../harness/scenario';

export default scenario(
  'navigation-expo-router',
  async ({tracer, at, navigation}) => {
    if (!navigation) throw new Error('navigation-expo-router needs ctx.navigation');
    navigation.track();
    await navigation.open();
    tracer.startSpan('on_details', {startTime: at(300)}).end(at(400));
    await navigation.back();
    tracer.startSpan('after_back', {startTime: at(500)}).end(at(600));
  },
  {runners: ['e2e'], targets: ['android-expo', 'ios-expo', 'web']},
);
