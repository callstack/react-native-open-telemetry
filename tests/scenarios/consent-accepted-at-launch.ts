import {START_SPANS} from '../harness/normalize';
import {scenario} from '../harness/scenario';

export default scenario(
  'consent-accepted-at-launch',
  async ({tracer, at, getAppStart}) => {
    if (getAppStart?.()) throw new Error('getAppStart() returned a start from before the answer');
    tracer.startSpan('accepted', {startTime: at(0)}).end(at(10));
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare'], automaticScopes: [START_SPANS], ownTest: true},
);
