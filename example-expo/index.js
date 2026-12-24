import {Platform} from 'react-native';
import {startSdk} from '../example/src/instrumentations';

const webOption = name => (Platform.OS === 'web' ? new URLSearchParams(location.search).get(name) : null);

const collector = Platform.OS === 'android' ? 'http://10.0.2.2:4318' : 'http://localhost:4318';

startSdk({
  serviceName: 'verify',
  exportConfig: {
    headers: {'x-api-key': 'test'},
    traces: {url: `${collector}/v1/traces`},
    logs: {url: `${collector}/v1/logs`},
    ...(webOption('metrics') === 'off' ? {} : {metrics: {url: `${collector}/v1/metrics`, headers: {'x-dataset': 'test'}}}),
  },
  session: {sampleRatio: Number(webOption('session-sample-ratio') ?? 1)},
  traceRatio: Number(webOption('trace-ratio') ?? 1),
  enabled: webOption('enabled') !== 'off',
  ignoreUrls: ['*/echo?ignored'],
  propagateTraceHeaderCorsUrls: ['*:4318/echo'],
});

require('expo-router/entry');
