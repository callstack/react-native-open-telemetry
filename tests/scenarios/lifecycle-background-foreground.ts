import {LIFECYCLE_EVENTS} from '../harness/normalize';
import {scenario} from '../harness/scenario';

export default scenario(
  'lifecycle-background-foreground',
  async ({backgrounded, setGlobalAttributes}) => {
    if (!backgrounded || !setGlobalAttributes) throw new Error('lifecycle-background-foreground needs a device');
    setGlobalAttributes({'user.tier': 'pro'});
    await backgrounded();
  },
  {runners: ['e2e'], targets: ['android', 'ios'], automaticScopes: [LIFECYCLE_EVENTS], ownTest: true},
);
