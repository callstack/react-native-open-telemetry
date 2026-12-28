import {Platform} from 'react-native';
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

const collector = Platform.OS === 'android' ? 'http://10.0.2.2:4318' : 'http://localhost:4318';
export const exportConfig = {
  headers: {'x-api-key': 'test'},
  traces: {url: `${collector}/v1/traces`},
  logs: {url: `${collector}/v1/logs`},
  metrics: {url: `${collector}/v1/metrics`, headers: {'x-dataset': 'test'}},
};

export const startSdk = (config?: SdkConfig) =>
  startReactNativeSdk({...config, instrumentations: [navigationInstrumentation, renderInstrumentation]});
