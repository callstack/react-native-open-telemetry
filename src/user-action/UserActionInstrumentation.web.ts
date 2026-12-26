import PressResponder from 'react-native-web/dist/modules/usePressEvents/PressResponder';
import TextInput from 'react-native-web/dist/exports/TextInput';
import {UserActionInstrumentationBase, type UserActionInstrumentationConfig} from './UserActionInstrumentationBase';

export type {UserActionInstrumentationConfig};

export class UserActionInstrumentation extends UserActionInstrumentationBase {
  constructor(config?: UserActionInstrumentationConfig) {
    super(
      PressResponder.prototype,
      ({delayLongPress, delayPressStart}) => (delayLongPress ?? 450) + (delayPressStart ?? 50),
      ({timeStamp, currentTarget, target}) => {
        const isKeyPress = currentTarget === document;
        const element: Element = isKeyPress ? target : currentTarget;
        return {
          startTime: timeStamp,
          id: element.getAttribute('data-testid'),
          label: element.getAttribute('aria-label'),
          text: () => element.textContent,
        };
      },
      config,
      TextInput,
    );
  }
}
