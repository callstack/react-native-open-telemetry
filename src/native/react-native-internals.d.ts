interface RejectionTracking {
  allRejections?: boolean;
  onUnhandled(id: number, error: unknown): void;
  onHandled(id: number): void;
}

declare module 'react-native/Libraries/Core/ExceptionsManager' {
  const ExceptionsManager: {handleException(error: unknown, isFatal: boolean): void};
  export default ExceptionsManager;
}

declare module 'react-native/Libraries/promiseRejectionTrackingOptions' {
  const options: RejectionTracking;
  export default options;
}

declare module 'react-native/Libraries/Components/TextInput/TextInputState' {
  const TextInputState: {isTextInput(element: unknown): boolean};
  export default TextInputState;
}

declare module 'react-native/Libraries/Components/RefreshControl/RefreshControl' {
  import type {ReactElement} from 'react';
  const RefreshControl: {prototype: {render(): ReactElement<any> | null}};
  export default RefreshControl;
}

declare module 'react-native/Libraries/Pressability/Pressability' {
  const Pressability: {prototype: import('../user-action/UserActionInstrumentationBase').PressHandling};
  export default Pressability;
}

declare module 'react-native-web/dist/modules/usePressEvents/PressResponder' {
  const PressResponder: {prototype: import('../user-action/UserActionInstrumentationBase').PressHandling};
  export default PressResponder;
}

declare const HermesInternal: {enablePromiseRejectionTracker?(options: RejectionTracking): void} | undefined;
