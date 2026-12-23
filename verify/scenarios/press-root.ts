import {scenario} from '../harness/scenario';

export default scenario(
  'press-root',
  async ({tracer, at, pressed}) => {
    if (!pressed) throw new Error('press scenarios need ctx.pressed');
    await pressed({
      'press-target': {
        label: 'Save order',
        onPress: async () => {
          tracer.startSpan('in_handler', {startTime: at(0)}).end(at(100));
          await null;
          tracer.startSpan('after_await', {startTime: at(200)}).end(at(300));
        },
      },
    });
    tracer.startSpan('after_press', {startTime: at(400)}).end(at(500));
  },
  {runners: ['e2e'], taps: ['press-target']},
);
