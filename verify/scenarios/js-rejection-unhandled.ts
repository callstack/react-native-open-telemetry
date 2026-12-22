import {reported, scenario} from '../harness/scenario';

export default scenario(
  'js-rejection-unhandled',
  async ({tracer, at}) => {
    tracer.startActiveSpan('job', {startTime: at(0)}, async span => {
      await null;
      span.end(at(10));
      throw new RangeError('unhandled');
    });
    await reported();
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
