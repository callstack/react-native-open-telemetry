import {scenario} from '../harness/scenario';

export default scenario(
  'background-flush',
  async ({tracer, at, native}) => {
    if (!native) throw new Error('background-flush needs ctx.native');
    tracer.startSpan('before_background', {startTime: at(0)}).end(at(10));
    native.count('verify', 'before_background', 1, {});
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
