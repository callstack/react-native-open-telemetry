# Setup

You need React Native 0.88 or later with the New Architecture and Hermes, Xcode 27 or later, Android minSdk 26, and `react-native-nitro-modules` 0.37.2 or a later 0.37 release.

## Install

v1 isn't on npm yet: until it is, this command installs 0.2.0.

```sh
npm install react-native-open-telemetry "react-native-nitro-modules@^0.37.2" @opentelemetry/api
```

### iOS pod

Add the core pod to your app target in `ios/Podfile`, then run `pod install`:

```ruby
pod 'ReactNativeOpenTelemetryCore', :path => '../node_modules/react-native-open-telemetry'
```

In an Expo app, use the config plugin instead. It adds that line for you:

```json
{ "expo": { "plugins": ["react-native-open-telemetry"] } }
```

### Metro

Wrap your config with `withOtel`, so the SDK starts following your code before any of it runs. Otherwise some spans can lose their parent:

```js
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const { withOtel } = require('react-native-open-telemetry/metro');

module.exports = withOtel(mergeConfig(getDefaultConfig(__dirname), {}));
```

In an Expo app:

```js
const { getDefaultConfig } = require('expo/metro-config');
const { withOtel } = require('react-native-open-telemetry/metro');

module.exports = withOtel(getDefaultConfig(__dirname));
```

### Re.Pack

If you bundle with [Re.Pack](https://re-pack.dev), there is no config to wrap. Check that `rspack.config.mjs` has `Repack.getResolveOptions({ enablePackageExports: true })`, then import the setup file on the first line of `index.js`, above [`./telemetry`](#start-in-js):

```js
// index.js
import 'react-native-open-telemetry/setup';
import './telemetry';
```

If React loads before the setup file, spans started after a press opens a screen or runs an effect lose their parent, and nothing warns you.

Tested in release builds on Android and iOS with Re.Pack 5.4.1 and Rspack 2.1.3.

### Expo web

Also compile `async` functions in `babel.config.js`, otherwise spans lose their parent after `await`:

```js
module.exports = api => {
  const web = api.caller(c => c?.platform === 'web');
  return {
    presets: ['babel-preset-expo'],
    plugins: web
      ? [
          '@babel/plugin-transform-async-generator-functions',
          '@babel/plugin-transform-async-to-generator',
        ]
      : [],
  };
};
```

### Rebuild

Rebuild the app. The package has native code, so it doesn't run in Expo Go.

## Start in JS

Call `startReactNativeSdk` in its own file, and import that file first in `index.js` (with Re.Pack, after the setup file), so the SDK starts before the rest of your app loads:

```js
// index.js
import './telemetry';
```

This is all you need to start on Android, iOS and web. [`instrumentations`](instrumentations/README.md) says what is recorded for you.

```ts
// telemetry.ts
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { ErrorsInstrumentation } from 'react-native-open-telemetry/errors';
import { NetworkInstrumentation } from 'react-native-open-telemetry/network';

startReactNativeSdk({
  instrumentations: [
    new NetworkInstrumentation(),
    new ErrorsInstrumentation(),
  ],
  serviceName: 'my-app',
  serviceVersion: '1.0.0',
  resourceAttributes: {
    'deployment.environment.name': 'production',
  },
  exportConfig: {
    headers: {
      'x-api-key': KEY,
    },
    traces: {
      url: 'https://my-collector.com:4318/v1/traces',
    },
    logs: {
      url: 'https://my-collector.com:4318/v1/logs',
    },
    metrics: {
      url: 'https://my-collector.com:4318/v1/metrics',
    },
  },
});
```

## Start in native code (recommended)

To also measure the app start, and catch crashes that happen before your JS runs, start the SDK in native code first. Keep `startReactNativeSdk`, which records what your JS does. If Expo generates your native folders, starting only in JS is simpler.

`RNOtel.start` never throws: on bad config it logs an error and telemetry stays off.

### Android

```kt
import com.callstack.otel.RNOtel
import com.callstack.otel.instrumentation.*

class MainApplication : Application(), ReactApplication {
    override fun onCreate() {
        super.onCreate()

        // Start the SDK, before loadReactNative(this)
        RNOtel.start(this) {
            serviceName = "my-app"
            serviceVersion = "1.0.0"
            resourceAttributes = mapOf("deployment.environment.name" to "production")
            instrumentations = listOf(
                AppStartInstrumentation(),
                LifecycleInstrumentation(),
                SessionInstrumentation(),
                CrashInstrumentation(),
                AnrInstrumentation(),
            )
            export {
                headers = mapOf("x-api-key" to KEY)
                traces { url = "https://my-collector.com:4318/v1/traces" }
                logs { url = "https://my-collector.com:4318/v1/logs" }
                metrics { url = "https://my-collector.com:4318/v1/metrics" }
            }
        }
    }
}
```

### iOS

```swift
import ReactNativeOpenTelemetryCore

// AppDelegate, application(_:didFinishLaunchingWithOptions:), before React Native starts
RNOtel.start { c in
  c.serviceName = "my-app"
  c.serviceVersion = "1.0.0"
  c.instrumentations = [
    AppStartInstrumentation(),
    LifecycleInstrumentation(),
    SessionInstrumentation(),
    CrashInstrumentation(),
    AnrInstrumentation(),
    NetworkInstrumentation(),
  ]
  c.export = .init(
    headers: ["x-api-key": KEY],
    traces: .init(url: "https://my-collector.com:4318/v1/traces"),
    logs: .init(url: "https://my-collector.com:4318/v1/logs"),
    metrics: .init(url: "https://my-collector.com:4318/v1/metrics")
  )
}
```

### JS settings after a native start

JS joins the SDK that native code started. These settings then come from native code, whatever you pass in JS:

* `serviceName`, `serviceVersion` and `resourceAttributes`
* `exportConfig` and `diskBuffering`
* `session` and `traceRatio`
* `ignoreUrls` and `propagateTraceHeaderCorsUrls`

The others cover what JS records, so still set them in JS: `instrumentations` (except the [ones that run in native code](instrumentations/README.md#where-to-list-them)), `sampler`, processors, `views`, limits and `propagators`.

## Export settings

Send to an [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/) or straight to a backend that accepts OTLP. Each `url` is the OTLP/HTTP endpoint of its signal, used as given (no path is appended). A signal without a `url` is off. On the Android emulator, `10.0.2.2` is your computer.

`exportConfig`, `export { }` in Kotlin and `.init(…)` in Swift take these settings too. Set them for all signals, or inside one signal to change only that one:

| JS | Kotlin | Swift | Default |
| --- | --- | --- | --- |
| `headers` | `headers` | `headers` | none |
| `timeoutMillis: 10_000` | `timeout = 10.seconds` | `timeout: 10` | 10 seconds |
| `compression: 'gzip'` | `compression = "gzip"` | `compression: "gzip"` | `gzip`; `none` turns it off |

The timeout is how long one export may take. Browsers can't compress a request, so `compression` has no effect on web.

If the server rejects a batch, for example because of a wrong key or path, that batch is dropped. Logcat and the Xcode console show the HTTP status. On web, the browser console shows the failed request, sometimes as a CORS error without the status.

Data arriving? [Query it](queries.md).
