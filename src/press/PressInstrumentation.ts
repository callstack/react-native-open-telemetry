import Pressability from 'react-native/Libraries/Pressability/Pressability';
import {PressInstrumentationBase} from './PressInstrumentationBase';

export class PressInstrumentation extends PressInstrumentationBase {
  constructor() {
    super(Pressability.prototype, ({nativeEvent, currentTarget}) => {
      const props = currentTarget?.__internalInstanceHandle?.memoizedProps;
      return {startTime: nativeEvent?.timestamp, id: props?.testID, label: props?.accessibilityLabel};
    });
  }
}
