import {registerRootComponent} from 'expo';
import {Platform} from 'react-native';
import {startReactNativeSdk} from 'react-native-open-telemetry';
import {ScenariosScreen} from '../example/src/ScenariosScreen';

const webOption = name => (Platform.OS === 'web' ? new URLSearchParams(location.search).get(name) : null);

startReactNativeSdk({
  serviceName: 'verify',
  exportConfig: {
    url: Platform.OS === 'android' ? 'http://10.0.2.2:4318/v1/traces' : 'http://localhost:4318/v1/traces',
    headers: {'x-api-key': 'test'},
  },
  session: {sampleRatio: Number(webOption('session-sample-ratio') ?? 1)},
  traceRatio: Number(webOption('trace-ratio') ?? 1),
  ignoreUrls: ['*/echo?ignored'],
  propagateTraceHeaderCorsUrls: ['*:4318/echo'],
});

registerRootComponent(ScenariosScreen);
