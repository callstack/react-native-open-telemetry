import {scenario} from '../harness/scenario';

export default scenario(
  'refresh-root',
  async ({tracer, at, refreshed}) => {
    if (!refreshed) throw new Error('refresh scenarios need ctx.refreshed');
    await refreshed({
      'refresh-target': {
        label: 'Feed',
        onRefresh: async () => {
          tracer.startSpan('in_handler', {startTime: at(0)}).end(at(100));
          await null;
          tracer.startSpan('after_await', {startTime: at(200)}).end(at(300));
        },
      },
    });
    tracer.startSpan('after_refresh', {startTime: at(400)}).end(at(500));
  },
  {runners: ['e2e'], targets: ['android', 'ios'], refreshes: ['refresh-target']},
);