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

declare const HermesInternal: {enablePromiseRejectionTracker?(options: RejectionTracking): void} | undefined;
