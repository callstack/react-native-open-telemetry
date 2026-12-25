import {scenario, traceparentOf} from '../harness/scenario';

export default scenario(
  'sampling-off',
  async ({tracer, at, native}) => {
    tracer.startActiveSpan('js.parent', {startTime: at(0)}, span => {
      native?.doWork(traceparentOf(span), at(100), at(200));
      span.end(at(300));
    });
    native?.doWork('', at(400), at(500));
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare', 'web'], ownTest: true},
);
