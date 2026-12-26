import {scenario} from '../harness/scenario';

export default scenario(
  'submit-root',
  async ({tracer, at, submitted}) => {
    if (!submitted) throw new Error('submit scenarios need ctx.submitted');
    await submitted({
      'submit-target': {
        label: 'Sign in',
        onSubmitEditing: async () => {
          tracer.startSpan('in_handler', {startTime: at(0)}).end(at(100));
          await null;
          tracer.startSpan('after_await', {startTime: at(200)}).end(at(300));
        },
      },
    });
    tracer.startSpan('after_submit', {startTime: at(400)}).end(at(500));
  },
  {runners: ['e2e'], submits: {'submit-target': 'hunter2 secret'}},
);