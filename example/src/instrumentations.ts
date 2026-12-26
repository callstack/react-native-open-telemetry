import {startReactNativeSdk, type SdkConfig} from 'react-native-open-telemetry';
import {NavigationInstrumentation} from 'react-native-open-telemetry/navigation';
import {RenderInstrumentation} from 'react-native-open-telemetry/render';

export const navigationInstrumentation = new NavigationInstrumentation();
export const renderInstrumentation = new RenderInstrumentation({minDurationMs: 0});

const {ErrorUtils} = globalThis as any;
const closeApp = ErrorUtils?.getGlobalHandler();
ErrorUtils?.setGlobalHandler((error: unknown, isFatal: boolean) => {
  if (!(globalThis as any).appHandlesErrors) closeApp?.(error, isFatal);
});

export const startSdk = (config?: SdkConfig) =>
  startReactNativeSdk({...config, instrumentations: [navigationInstrumentation, renderInstrumentation]});
