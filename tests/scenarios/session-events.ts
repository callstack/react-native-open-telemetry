import {SESSION_SCOPES} from '../harness/normalize';
import {scenario} from '../harness/scenario';

export default scenario(
  'session-events',
  async ({backgrounded, setGlobalAttributes}) => {
    if (!backgrounded || !setGlobalAttributes) throw new Error('session-events needs an app');
    setGlobalAttributes({'user.tier': 'pro'});
    await backgrounded();
  },
  {runners: ['e2e'], automaticScopes: SESSION_SCOPES, ownTest: true},
);
