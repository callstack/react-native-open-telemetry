import {reported, scenario} from '../harness/scenario';

export default scenario(
  'press-throws',
  async ({pressed}) => {
    if (!pressed) throw new Error('press scenarios need ctx.pressed');
    await new Promise<void>(resolve => {
      pressed({
        'press-throwing': {
          onPress: () => {
            resolve();
            throw new TypeError('press');
          },
        },
      });
    });
    await reported();
  },
  {runners: ['e2e'], targets: ['android', 'ios'], taps: ['press-throwing'], ownTest: true},
);
