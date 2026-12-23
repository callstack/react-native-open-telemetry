import {reported, scenario} from '../harness/scenario';

export default scenario(
  'disk-offline-relaunch',
  async ({tracer, at, backgrounded}) => {
    if (!backgrounded) throw new Error('disk-offline-relaunch needs ctx.backgrounded');
    await backgrounded();
    tracer.startSpan('offline', {startTime: at(0)}).end(at(10));
    Promise.reject(new RangeError('offline'));
    await reported();
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
