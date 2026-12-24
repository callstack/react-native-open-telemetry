import {scenario} from '../harness/scenario';

export const KEEPS_TWO_TEST_TRACES = 0x0a000003 / 0xffffffff;

export default scenario(
  'sampling-ratio',
  async ({tracer, at}) => {
    for (let i = 1; i <= 4; i++) tracer.startSpan(`trace.${i}`, {startTime: at(i * 100)}).end(at(i * 100 + 50));
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare', 'web'], ownTest: true},
);
