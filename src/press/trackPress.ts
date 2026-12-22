import Pressability from 'react-native/Libraries/Pressability/Pressability';
import {tracePresses} from './tracePresses';

export const trackPress = (): void =>
  tracePresses(Pressability.prototype, ({nativeEvent, currentTarget}) => {
    const props = currentTarget?.__internalInstanceHandle?.memoizedProps;
    return {startTime: nativeEvent?.timestamp, id: props?.testID, label: props?.accessibilityLabel};
  });
