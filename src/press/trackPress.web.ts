import PressResponder from 'react-native-web/dist/modules/usePressEvents/PressResponder';
import {tracePresses} from './tracePresses';

export const trackPress = (): void =>
  tracePresses(PressResponder.prototype, ({timeStamp, currentTarget, target}) => {
    const isKeyPress = currentTarget === document;
    const element: Element = isKeyPress ? target : currentTarget;
    return {startTime: timeStamp, id: element.getAttribute('data-testid'), label: element.getAttribute('aria-label')};
  });
