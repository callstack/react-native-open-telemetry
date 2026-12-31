import {AggregationTemporality} from '@opentelemetry/sdk-metrics';
import {Platform} from 'react-native';
import {exportConfig, startSdk} from '../example/src/instrumentations';

const webOption = name => (Platform.OS === 'web' ? new URLSearchParams(location.search).get(name) : null);

if (webOption('start') !== 'later') startSdk({
  ...(Platform.OS === 'web' ? {serviceName: 'verify'} : {resourceAttributes: {'service.name': 'verify'}}),
  exportConfig: {
    ...exportConfig,
    ...(webOption('logs') === 'off' && {logs: undefined}),
    ...(webOption('metrics') === 'off' && {metrics: undefined}),
    ...(webOption('temporality') === 'delta' && {metrics: {...exportConfig.metrics, temporalityPreference: AggregationTemporality.DELTA}}),
  },
  session: {sampleRatio: Number(webOption('session-sample-ratio') ?? 1)},
  traceRatio: Number(webOption('trace-ratio') ?? 1),
  ignoreUrls: ['*/echo?ignored'],
  propagateTraceHeaderCorsUrls: ['*:4318/echo'],
});

require('expo-router/entry');
