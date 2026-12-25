import {scenario} from '../harness/scenario';

export default scenario(
  'press-no-leak',
  async ({tracer, at, pressed}) => {
    if (!pressed) throw new Error('press scenarios need ctx.pressed');
    let secondPressed = () => {};
    const untilSecondPress = new Promise<void>(resolve => (secondPressed = resolve));
    const job = async (name: string) => {
      await untilSecondPress;
      tracer.startSpan(name, {startTime: at(0)}).end(at(100));
    };
    await pressed({
      'press-first': {onPress: () => job('first.job')},
      'press-second': {
        onPress: () => {
          secondPressed();
          return job('second.job');
        },
      },
    });
  },
  {runners: ['e2e'], taps: ['press-first', 'press-second']},
);
