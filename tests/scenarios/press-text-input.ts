import {scenario} from '../harness/scenario';

export default scenario(
  'press-text-input',
  async ({tracer, at, pressed}) => {
    if (!pressed) throw new Error('press scenarios need ctx.pressed');
    await pressed({
      'press-input': {
        input: true,
        onPress: async () => tracer.startSpan('in_handler', {startTime: at(0)}).end(at(100)),
      },
    });
  },
  {runners: ['e2e'], targets: ['android', 'ios'], taps: ['press-input']},
);
