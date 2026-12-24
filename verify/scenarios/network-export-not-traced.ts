import {scenario} from '../harness/scenario';

export default scenario(
  'network-export-not-traced',
  async ({tracer, getMeter, at, forceFlush}) => {
    if (!forceFlush) throw new Error('network-export-not-traced needs ctx.forceFlush');
    tracer.startSpan('first_export', {startTime: at(0)}).end(at(10));
    getMeter('verify').createCounter('exported').add(1);
    await forceFlush();
    tracer.startSpan('second_export', {startTime: at(20)}).end(at(30));
  },
  {runners: ['e2e']},
);
