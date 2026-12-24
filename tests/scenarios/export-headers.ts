import {scenario} from '../harness/scenario';

export default scenario(
  'export-headers',
  async ({tracer, getMeter, at}) => {
    tracer.startSpan('headers', {startTime: at(0)}).end(at(10));
    getMeter('verify').createCounter('headers').add(1);
  },
  {runners: ['e2e'], targets: ['android', 'ios', 'web'], ownTest: true},
);
