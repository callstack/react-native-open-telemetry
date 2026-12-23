import PressResponder from 'react-native-web/dist/modules/usePressEvents/PressResponder';
import {PressInstrumentationBase} from './PressInstrumentationBase';

export class PressInstrumentation extends PressInstrumentationBase {
  constructor() {
    super(PressResponder.prototype, ({timeStamp, currentTarget, target}) => {
      const isKeyPress = currentTarget === document;
      const element: Element = isKeyPress ? target : currentTarget;
      return {startTime: timeStamp, id: element.getAttribute('data-testid'), label: element.getAttribute('aria-label')};
    });
  }
}
