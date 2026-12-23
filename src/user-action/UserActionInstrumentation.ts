import Pressability from 'react-native/Libraries/Pressability/Pressability';
import {UserActionInstrumentationBase, type UserActionInstrumentationConfig} from './UserActionInstrumentationBase';

export type {UserActionInstrumentationConfig};

export class UserActionInstrumentation extends UserActionInstrumentationBase {
  constructor(config?: UserActionInstrumentationConfig) {
    super(
      Pressability.prototype,
      ({delayLongPress, delayPressIn}) => (delayLongPress == null ? 500 : delayLongPress + (delayPressIn ?? 0)),
      ({nativeEvent, currentTarget}, {_responderID}) => {
        const element = currentTarget ?? _responderID;
        const props = element?.__internalInstanceHandle?.memoizedProps;
        return {startTime: nativeEvent?.timestamp, id: props?.testID, label: () => props?.accessibilityLabel ?? element?.textContent};
      },
      config,
    );
  }
}
