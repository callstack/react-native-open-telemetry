import {scenario} from '../harness/scenario';

export default scenario(
  'press-long',
  async ({tracer, at, pressed}) => {
    if (!pressed) throw new Error('press scenarios need ctx.pressed');
    await pressed({
      'press-held': {
        long: true,
        onPress: async () => tracer.startSpan('in_handler', {startTime: at(0)}).end(at(100)),
      },
    }, {captureWidgetText: true});
  },
  {runners: ['e2e'], longPresses: ['press-held']},
);
