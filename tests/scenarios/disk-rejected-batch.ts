import {scenario} from '../harness/scenario';

export default scenario(
  'disk-rejected-batch',
  async ({tracer, at, forceFlush}) => {
    if (!forceFlush) throw new Error('disk-rejected-batch needs ctx.forceFlush');
    tracer.startSpan('rejected', {startTime: at(0)}).end(at(10));
    await forceFlush();
    tracer.startSpan('accepted', {startTime: at(20)}).end(at(30));
  },
  {runners: ['e2e'], targets: ['android', 'ios'], ownTest: true},
);
