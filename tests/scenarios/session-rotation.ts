import {scenario} from '../harness/scenario';

export default scenario(
  'session-rotation',
  async ({tracer, at, backgrounded}) => {
    if (!backgrounded) throw new Error('session-rotation needs ctx.backgrounded');
    tracer.startSpan('before_background', {startTime: at(0)}).end(at(100));
    await backgrounded();
    tracer.startSpan('after_foreground', {startTime: at(200)}).end(at(300));
  },
  {runners: ['e2e'], ownTest: true},
);
