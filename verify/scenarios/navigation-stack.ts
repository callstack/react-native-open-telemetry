import {scenario} from '../harness/scenario';

export default scenario(
  'navigation-stack',
  async ({tracer, at, navigation}) => {
    if (!navigation) throw new Error('navigation scenarios need ctx.navigation');
    navigation.track();
    await tracer.startActiveSpan('press', {startTime: at(0)}, span => {
      const opened = navigation.open();
      span.end(at(50));
      return opened;
    });
    tracer.startSpan('on_details', {startTime: at(300)}).end(at(400));
    await navigation.back();
    tracer.startSpan('after_back', {startTime: at(500)}).end(at(600));
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare']},
);
