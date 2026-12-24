import {measureStart} from '../harness/appStart';
import {START_SPANS} from '../harness/normalize';
import {scenario} from '../harness/scenario';

export default scenario('app-start-cold-js-init', async ctx => measureStart(ctx), {
  runners: ['e2e'],
  targets: ['android-expo', 'ios-expo'],
  automaticScopes: [START_SPANS],
  ownTest: true,
});
