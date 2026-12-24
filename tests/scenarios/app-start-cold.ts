import {startThenReturn} from '../harness/appStart';
import {START_SPANS} from '../harness/normalize';
import {scenario} from '../harness/scenario';

export default scenario('app-start-cold', startThenReturn, {
  runners: ['e2e'],
  targets: ['android-bare'],
  automaticScopes: [START_SPANS],
  ownTest: true,
});
