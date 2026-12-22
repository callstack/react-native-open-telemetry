import {scenario} from '../harness/scenario';
import navigationStack from './navigation-stack';

export default scenario('navigation-expo-router', navigationStack.run, {
  runners: ['e2e'],
  targets: ['android-expo', 'ios-expo', 'web'],
});
