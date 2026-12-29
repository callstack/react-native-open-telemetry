import {Platform} from 'react-native';
import {FilteringLogRecordProcessor, startReactNativeSdk, type SdkConfig} from 'react-native-open-telemetry';
import {SamplingDecision} from '@opentelemetry/sdk-trace';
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
  startReactNativeSdk({
    ...config,
    spanLimits: {attributeCountLimit: 10, eventCountLimit: 2, linkCountLimit: 1, attributePerEventCountLimit: 3, attributePerLinkCountLimit: 2},
    logRecordLimits: {attributeCountLimit: 8},
    instrumentations: [navigationInstrumentation, renderInstrumentation],
    sampler: {shouldSample: (_context, _traceId, name) => ({decision: name === 'noise' ? SamplingDecision.NOT_RECORD : SamplingDecision.RECORD_AND_SAMPLED})},
    logRecordProcessors: sdkProcessor => [
      new FilteringLogRecordProcessor(sdkProcessor, ({attributes}) => attributes['exception.message'] !== 'noise'),
    ],
  });
