import {scenario} from '../harness/scenario';

export default scenario(
  'spike-stream',
  async ({tracer, echoUrl}) => {
    let n = 0;
    setInterval(() => {
      tracer.startSpan(`s${++n}`).end();
      if (n % 10 === 0) Promise.reject(new Error(`r${n / 10}`));
      void fetch(`${echoUrl!.replace('4352/echo', '4353')}/n?ignored=${n}`, {method: 'POST'});
    }, 100);
    await new Promise(() => {});
  },
  {runners: [], targets: ['android', 'ios']},
);
