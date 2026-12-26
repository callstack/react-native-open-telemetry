import {reported, scenario} from '../harness/scenario';

export default scenario(
  'render-component',
  async ({rendered}) => {
    if (!rendered) throw new Error('render scenarios need ctx.rendered');
    await rendered('OrderList');
    await reported();
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], taps: ['render-target']},
);