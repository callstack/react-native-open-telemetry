import {startReactNativeSdk, type SdkConfig} from 'react-native-open-telemetry';
import {NavigationInstrumentation} from 'react-native-open-telemetry/navigation';
import {UserActionInstrumentation} from 'react-native-open-telemetry/user-action';

export const userActionInstrumentation = new UserActionInstrumentation();
export const navigationInstrumentation = new NavigationInstrumentation();

export const startSdk = (config?: SdkConfig) => startReactNativeSdk({...config, instrumentations: [navigationInstrumentation]});
