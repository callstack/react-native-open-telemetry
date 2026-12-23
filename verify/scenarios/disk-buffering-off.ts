import {scenario} from '../harness/scenario';

export default scenario(
  'disk-buffering-off',
  async ({tracer, at}) => {
    tracer.startSpan('not_stored', {startTime: at(0)}).end(at(10));
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare']},
);
