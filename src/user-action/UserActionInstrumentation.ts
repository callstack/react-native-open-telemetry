import Pressability from 'react-native/Libraries/Pressability/Pressability';
import {UserActionInstrumentationBase} from './UserActionInstrumentationBase';

export class UserActionInstrumentation extends UserActionInstrumentationBase {
  constructor() {
    super(Pressability.prototype, ({nativeEvent, currentTarget}) => {
      const props = currentTarget?.__internalInstanceHandle?.memoizedProps;
      return {startTime: nativeEvent?.timestamp, id: props?.testID, label: props?.accessibilityLabel};
    });
  }
}
