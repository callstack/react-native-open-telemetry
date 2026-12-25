import {scenario} from '../harness/scenario';

export default scenario(
  'global-attributes',
  async ({tracer, at, setGlobalAttributes}) => {
    if (!setGlobalAttributes) throw new Error('global-attributes needs ctx.setGlobalAttributes');
    setGlobalAttributes({'app.screen.name': 'Cart', 'user.tier': 'pro'});
    const onCart = tracer.startSpan('started_on_cart', {
      startTime: at(0),
      attributes: {'app.screen.name': 'Modal', 'own': 1},
    });
    setGlobalAttributes({'app.screen.name': 'Pay', 'user.tier': null});
    onCart.end(at(100));
    tracer.startSpan('started_on_pay', {startTime: at(200)}).end(at(300));
    setGlobalAttributes({'app.screen.name': null});
    tracer.startSpan('started_after_clear', {startTime: at(400)}).end(at(500));
  },
  {runners: ['e2e']},
);
