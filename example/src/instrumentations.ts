import {startReactNativeSdk, type SdkConfig} from 'react-native-open-telemetry';
import {NavigationInstrumentation} from 'react-native-open-telemetry/navigation';

export const navigationInstrumentation = new NavigationInstrumentation();

const {ErrorUtils} = globalThis as any;
const closeApp = ErrorUtils?.getGlobalHandler();
ErrorUtils?.setGlobalHandler((error: unknown, isFatal: boolean) => {
  if (!(globalThis as any).appHandlesErrors) closeApp?.(error, isFatal);
});

export const startSdk = (config?: SdkConfig) => startReactNativeSdk({...config, instrumentations: [navigationInstrumentation]});
