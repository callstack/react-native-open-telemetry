import {scenario} from '../harness/scenario';

export default scenario(
  'press-effect',
  async ({tracer, at, pressed}) => {
    if (!pressed) throw new Error('press scenarios need ctx.pressed');
    let finish = () => {};
    const finished = new Promise<void>(resolve => (finish = resolve));
    await pressed({
      'press-opens': {
        label: 'Show orders',
        onPress: () => finished,
        effect: async () => {
          tracer.startSpan('in_effect', {startTime: at(0)}).end(at(100));
          await null;
          tracer.startSpan('after_await', {startTime: at(200)}).end(at(300));
          finish();
        },
      },
    });
  },
  {runners: ['e2e'], taps: ['press-opens']},
);
