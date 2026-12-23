import {startReactNativeSdk, type SdkConfig} from 'react-native-open-telemetry';
import {NavigationInstrumentation} from 'react-native-open-telemetry/navigation';
import {PressInstrumentation} from 'react-native-open-telemetry/press';

export const pressInstrumentation = new PressInstrumentation();
export const navigationInstrumentation = new NavigationInstrumentation();

export const startSdk = (config?: SdkConfig) => startReactNativeSdk({...config, instrumentations: [navigationInstrumentation]});
