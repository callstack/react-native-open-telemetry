import {Platform} from 'react-native';
import {startReactNativeSdk} from 'react-native-open-telemetry';

const webOption = name => (Platform.OS === 'web' ? new URLSearchParams(location.search).get(name) : null);

const collector = Platform.OS === 'android' ? 'http://10.0.2.2:4352' : 'http://localhost:4352';

startReactNativeSdk({
  serviceName: 'verify',
  exportConfig: {
    headers: {'x-api-key': 'test'},
    traces: {url: `${collector}/v1/traces`},
    logs: {url: `${collector}/v1/logs`},
  },
  session: {sampleRatio: Number(webOption('session-sample-ratio') ?? 1)},
  traceRatio: Number(webOption('trace-ratio') ?? 1),
  ignoreUrls: ['*/echo?ignored'],
  propagateTraceHeaderCorsUrls: ['*:4352/echo'],
});

require('expo-router/entry');
