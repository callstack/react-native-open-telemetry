# react-native-open-telemetry

> [!IMPORTANT]
> `main` is the unreleased v1, and this page describes it. npm serves 0.2.0, which has a different API: see the [0.2.0 docs](https://github.com/callstack/react-native-open-telemetry/tree/v0.2.0#readme).

Best in class observability brought to React Native.

* **OpenTelemetry** is a collection of APIs, SDKs, and tools developed by [OpenTelemetry](https://github.com/open-telemetry) to instrument, generate, collect, and export telemetry data. See [What is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/) for more information.
* **react-native-open-telemetry** is a library that allows you to easily use **OpenTelemetry's** JS and Native bindings inside your React Native app.

## Features

* **Telemetry without lock-in**. Send to **any OTLP compliant backend** including [vendors](https://opentelemetry.io/ecosystem/vendors/)
* [**Tracing** API](https://opentelemetry.io/docs/specs/otel/trace/api/)
* [**Metrics** API](https://opentelemetry.io/docs/specs/otel/metrics/api/) in JS and native code, exported together
* [**Logs** API](https://opentelemetry.io/docs/specs/otel/logs/api/) in JS and native code, with the trace ID of the span that caused them
* **One trace across JS and Native**, exported together
* Context carried through `await`, promises and timers
* **Sessions**: `session.id` and `session.previous_id` on every JS and native span, and an [event](#sessions) when a session starts or ends
* **You choose what is recorded**: requests, errors, crashes and the rest are [instrumentations](#instrumentations) you list
* **Requests**: one client span per `fetch` and `XMLHttpRequest`, and for requests made by native code. [Choose](#network) which URLs are traced and which receive `traceparent`
* **Sampling** by session and by trace, with the same decision in JS and native
* **App start and lifecycle** on Android and iOS: how long the native start took, and when the app went to the background and came back. [Measure](#app-start) the whole wait until your first screen
* **Navigation** (optional): a span per navigation and `app.screen.name` on every later span, for React Navigation and Expo Router
* **User actions** (optional): a trace per press and long press, with everything its handler starts inside it
* **Offline support** on Android and iOS: telemetry is stored on disk until it is sent, also across app launches
* **Web**, **Android** and **iOS** support

## Platform support

| Platform | Support |
| --- | --- |
| **web** | ☑️ Stable |
| **android** | ☑️ Stable JS and Native |
| **ios** | ☑️ Stable JS and Native |

Requires React Native **0.88+** (New Architecture, Hermes), Xcode **27+** and Android minSdk **26**.

## Installation

```sh
npm install react-native-open-telemetry react-native-nitro-modules @opentelemetry/api
```

**iOS** — add the core pod to your app target in `ios/Podfile`, then run `pod install`:

```ruby
pod 'ReactNativeOpenTelemetryCore', :path => '../node_modules/react-native-open-telemetry'
```

**Expo** — use the config plugin instead, it adds that line for you:

```json
{ "expo": { "plugins": ["react-native-open-telemetry"] } }
```

**Metro** — wrap the merged config, so context tracking starts before any of your code:

```js
const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config'); // Expo: expo/metro-config
const {withOtel} = require('react-native-open-telemetry/metro');

module.exports = withOtel(mergeConfig(getDefaultConfig(__dirname), {}));
```

On **Expo web**, also lower `async` in `babel.config.js`, otherwise spans lose their parent after `await`:

```js
module.exports = api => {
  const web = api.caller(c => c?.platform === 'web');
  return {
    presets: ['babel-preset-expo'],
    plugins: web ? ['@babel/plugin-transform-async-generator-functions', '@babel/plugin-transform-async-to-generator'] : [],
  };
};
```

## Usage

### 1. Start the native SDK (recommended)

Start in native code, before React Native, so you can trace from the very start of the app. It never throws: on bad config it logs an error and telemetry stays off.

See OpenTelemetry's [Java](https://opentelemetry.io/docs/languages/java/api/#tracerprovider) and [Swift](https://opentelemetry.io/docs/languages/swift/) documentation for more information on available APIs.

**Android**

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
                AppStartInstrumentation(), LifecycleInstrumentation(), SessionInstrumentation(), CrashInstrumentation(), AnrInstrumentation(),
            )
            export {
                headers = mapOf("x-api-key" to KEY)
                traces { url = "https://my-collector.com:4318/v1/traces" }
                logs { url = "https://my-collector.com:4318/v1/logs" }
                metrics { url = "https://my-collector.com:4318/v1/metrics" }
            }
        }

        // Use available APIs
        val span = RNOtel.tracer("native-scope-name").spanBuilder("native-work").startSpan()
        span.end()
    }
}
```

**iOS**

```swift
import ReactNativeOpenTelemetryCore

// AppDelegate, application(_:didFinishLaunchingWithOptions:), before React Native starts
RNOtel.start { c in
  c.serviceName = "my-app"
  c.serviceVersion = "1.0.0"
  c.instrumentations = [
    AppStartInstrumentation(), LifecycleInstrumentation(), SessionInstrumentation(), CrashInstrumentation(), AnrInstrumentation(),
    NetworkInstrumentation(),
  ]
  c.export = .init(headers: ["x-api-key": KEY],
                   traces: .init(url: "https://my-collector.com:4318/v1/traces"),
                   logs: .init(url: "https://my-collector.com:4318/v1/logs"),
                   metrics: .init(url: "https://my-collector.com:4318/v1/metrics"))
}
```

### 2. Start the JS SDK

Call it in `index.js`, before the app is registered. When native already started, it attaches to it and `exportConfig` is ignored. Otherwise (web, or an Expo app without native code) it starts everything itself. [`instrumentations`](#instrumentations) says what is recorded for you.

```js
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { ErrorsInstrumentation } from 'react-native-open-telemetry/errors';
import { NetworkInstrumentation } from 'react-native-open-telemetry/network';

startReactNativeSdk({
  instrumentations: [new NetworkInstrumentation(), new ErrorsInstrumentation()],
  serviceName: 'my-app',
  serviceVersion: '1.0.0',
  resourceAttributes: { 'deployment.environment.name': 'production' },
  exportConfig: {
    headers: { 'x-api-key': KEY },
    traces: { url: 'https://my-collector.com:4318/v1/traces' },
    logs: { url: 'https://my-collector.com:4318/v1/logs' },
    metrics: { url: 'https://my-collector.com:4318/v1/metrics' },
  },
});
```

Each `url` is the OTLP/HTTP endpoint of its signal, used as given (no path is appended). A signal without a `url` is off.

`exportConfig`, `export { }` in Kotlin and `.init(…)` in Swift take three more settings. Set them for all signals or for one, whose own value wins:

| JS | Kotlin | Swift | Default |
| --- | --- | --- | --- |
| `headers` | `headers` | `headers` | none |
| `timeoutMillis: 10_000` | `timeout = 10.seconds` | `timeout: 10` | 10 seconds |
| `compression: 'gzip'` | `compression = "gzip"` | `compression: "gzip"` | `gzip`, or `none` to turn it off |

`timeout` is how long one export may take. Browsers can't compress a request, so `compression` has no effect on web.

If the server rejects a batch, for example because of a wrong key or path, that batch is dropped. Logcat and the Xcode console show the HTTP status. On web, the browser console shows the failed request, sometimes as a CORS error without the status.

### Instrumentations

An instrumentation records something for you. **Only the ones you list run**, and without any the SDK exports just the spans, logs and metrics you create yourself.

| Records | JS | Kotlin | Swift |
| --- | --- | --- | --- |
| [Requests](#network) | `NetworkInstrumentation` from `/network` | [wrap your client](#network) | `NetworkInstrumentation` |
| [JS errors](#errors) | `ErrorsInstrumentation` from `/errors` | | |
| [Native crashes](#native-crashes) | only if JS starts the SDK: `CrashInstrumentation` from `/crash` | `CrashInstrumentation` | `CrashInstrumentation` |
| [App freezes](#app-freezes) | only if JS starts the SDK: `AnrInstrumentation` from `/anr` | `AnrInstrumentation` | `AnrInstrumentation` |
| [Foreground and background](#foreground-and-background) | only if JS starts the SDK: `LifecycleInstrumentation` from `/lifecycle` | `LifecycleInstrumentation` | `LifecycleInstrumentation` |
| [Session start and end](#sessions) | on web, or if JS starts the SDK: `SessionInstrumentation` from `/session` | `SessionInstrumentation` | `SessionInstrumentation` |
| [Native app start](#app-start) | | `AppStartInstrumentation` | `AppStartInstrumentation` |
| [Navigation](#navigation-optional) | `NavigationInstrumentation` from `/navigation` | | |
| [Presses](#user-actions-optional) | `UserActionInstrumentation` from `/user-action` | | |
| [Renders](#render-optional) | `RenderInstrumentation` from `/render` | | |

* **List crashes, freezes, lifecycle and session events once, where the SDK starts.** That is native code if you call `RNOtel.start`. The JS classes are for apps that don't, such as an Expo app without native code: they only tell native what to run. After a native start they are ignored, with a warning. On web only `SessionInstrumentation` does something.
* **`NetworkInstrumentation` is separate for JS and native requests.** On iOS, add it in Swift for `URLSession` and in JS for `fetch` and `XMLHttpRequest`. If JS starts the SDK, listing it in JS covers both.
* **Add your own or someone else's.** JS takes any `Instrumentation` of [`@opentelemetry/browser-api`](https://github.com/open-telemetry/opentelemetry-browser), and Kotlin any `AndroidInstrumentation` of [opentelemetry-android](https://github.com/open-telemetry/opentelemetry-android). Swift takes types that implement `RNOtelInstrumentation`: a `name`, and an `install()` that runs once the SDK has started and can use `RNOtel.tracer` and `RNOtel.logger`.
* **In JS, `shutdown()` turns them off.** What you don't import isn't in your bundle.

### Trace your own code

Create spans with OpenTelemetry's own API. `withActiveSpan` runs your function in a span and returns its result. The span ends when the function returns or its promise settles, and an error is recorded on it before it is thrown again.

```js
import { trace } from '@opentelemetry/api';
import { wrapTracer } from '@opentelemetry/api/experimental';

const tracer = wrapTracer(trace.getTracer('shop'));

const chargeCard = cart => tracer.withActiveSpan('charge-card', () => api.charge(cart));
const saveOrder = cart => tracer.withActiveSpan('save-order', () => api.save(cart));

const checkout = cart =>
  tracer.withActiveSpan('checkout', async () => {
    await chargeCard(cart);
    await saveOrder(cart);
  });
```

Spans nest the way your functions call each other, also after an `await` and when they run at the same time. With [user actions](#user-actions) on, `<Button title="Pay" onPress={() => checkout(cart)} />` gives this trace:

```
app.widget.click
└─ checkout
   ├─ charge-card
   │  └─ POST
   └─ save-order
      └─ POST
```

It works the same in an effect, a transition or a React action:

```js
useEffect(() => {
  loadOrders(); // its spans belong to the press that opened this screen
}, []);
```

Two cases differ, because React runs the effect later, outside your function:

- **State set after an `await`:** the effects it causes start a new trace.
- **Two spans that set state at the same moment:** React handles both updates together, so the effects of both belong to the first span.

OpenTelemetry still marks `withActiveSpan` as experimental, so a minor release may change it. The stable alternative is [`startActiveSpan`](https://opentelemetry.io/docs/languages/js/instrumentation/#create-spans), where you end the span and record errors yourself.

### Resource

Every span, log and metric says which app and platform it came from. The SDK adds these [resource attributes](https://opentelemetry.io/docs/concepts/resources/) to your `serviceName`, `serviceVersion` and `resourceAttributes`:

| | Android | iOS | Web |
| --- | --- | --- | --- |
| `os.name` | `Android` | `iOS` (also on iPad) | – |
| `os.type` | `linux` | `darwin` | – |
| `os.version` | `16` | `27.0.0` | – |
| `android.os.api_level` | `36` | – | – |
| `device.manufacturer` | `Google` | `Apple` | – |
| `device.model.identifier` | `Pixel 9` | `iPhone18,3` | – |
| `telemetry.sdk.language` | `java` | `swift` | `webjs` |

The SDK doesn't collect a device or installation ID.

### Global attributes

Global attributes are added to every span and log recorded after you set them, in JS and in native code, errors included. Use them to say who the user is, with OpenTelemetry's [`user.id`](https://opentelemetry.io/docs/specs/semconv/registry/attributes/user/):

```js
import { setGlobalAttributes } from 'react-native-open-telemetry';

setGlobalAttributes({ 'user.id': 'u-42' });
setGlobalAttributes({ 'user.id': null }); // when they sign out
```

```kt
import io.opentelemetry.api.common.Attributes

RNOtel.setGlobalAttributes(Attributes.builder().put("user.id", "u-42").build())
RNOtel.removeGlobalAttributes("user.id")
```

```swift
RNOtel.setGlobalAttributes(["user.id": .string("u-42")])
RNOtel.removeGlobalAttributes("user.id")
```

* **Set them on every launch.** They are kept in memory only. On Android and iOS they survive a JS reload.
* **Once the JS SDK has started, set them from JS.** JS doesn't see a later change made in native code until it calls `setGlobalAttributes` itself or reloads.
* **[Native crashes](#native-crashes), [app freezes](#app-freezes) on Android and [metrics](#metrics) don't carry them.** To find the user of a crash or freeze, look up its `session.id` in your other records.

### Processors and views (optional)

Set these where the telemetry is recorded: `startReactNativeSdk` covers what JS records, including what the [instrumentations](#instrumentations) you list there record, and `RNOtel.start` covers [what native code records](#in-native-code). To cover both, set both.

Change what JS records before it is exported, or send it somewhere else too, with OpenTelemetry's own [span processors](https://opentelemetry.io/docs/specs/otel/trace/sdk/#span-processor), [log record processors](https://opentelemetry.io/docs/specs/otel/logs/sdk/#logrecordprocessor) and [metric views](https://opentelemetry.io/docs/specs/otel/metrics/sdk/#view):

```js
import { createDenyListAttributesProcessor } from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace';

const redactEmail = {
  onEmit(record) {
    if (record.attributes['user.email']) record.setAttribute('user.email', '[redacted]');
  },
  forceFlush: async () => {},
  shutdown: async () => {},
};

startReactNativeSdk({
  spanProcessors: [new BatchSpanProcessor({ exporter: new ConsoleSpanExporter() })],
  logRecordProcessors: [redactEmail],
  views: [{ instrumentName: 'cart.adds', attributesProcessors: [createDenyListAttributesProcessor(['user.id'])] }],
});
```

To drop logs or errors, pass a function instead of a list. It gets the SDK's own exporting processor, which you wrap in a `FilteringLogRecordProcessor`. Return `true` to keep a record:

```js
import { FilteringLogRecordProcessor, startReactNativeSdk } from 'react-native-open-telemetry';

startReactNativeSdk({
  logRecordProcessors: sdkProcessor => [
    new FilteringLogRecordProcessor(sdkProcessor, record => record.attributes['exception.message'] !== 'Network request failed'),
  ],
});
```

A filtered record is never stored or sent. The function returns the whole list: without `sdkProcessor` in it, the SDK exports no JS logs or errors, and with it twice, it exports them twice. Put all your conditions in one filter. To drop spans, use a [`sampler`](#sampling).

* **Processors run just before the SDK's own export and don't replace it.** The session and global attributes are already set. A processor can change a log record in `onEmit`, and a span in `onStart` or, to see attributes added later, `onEnding` (experimental). A processor that throws loses the log record or span it was given, error reports included.
* **Your own exporter may miss a fatal error on Android and iOS**, because the app closes before it has sent it. The SDK's own export [stores it first](#errors).
* **A view can also drop a metric**, with `AggregationType.DROP`.
* **`logRecordProcessors` need a `logs` url, and `views` a `metrics` url.** Without one they do nothing.
* **Exponential histograms from JS are exported on web only.** On Android and iOS, a JS metric whose view asks for one is lost.

#### In native code

`RNOtel.start` has the same options. They take the types of [opentelemetry-java](https://opentelemetry.io/docs/languages/java/sdk/) and [opentelemetry-swift](https://github.com/open-telemetry/opentelemetry-swift), and cover what you record with `RNOtel.tracer`, `logger` and `meter`, requests made by native code, and what the [instrumentations](#instrumentations) you list in `RNOtel.start` record, such as native crashes and app freezes.

```kt
import io.opentelemetry.contrib.filter.FilteringLogRecordProcessor
import io.opentelemetry.sdk.metrics.InstrumentSelector
import io.opentelemetry.sdk.metrics.View

RNOtel.start(this) {
    spanProcessors = listOf(MySpanProcessor())
    logRecordProcessors = { sdkProcessor ->
        listOf(FilteringLogRecordProcessor(sdkProcessor) { it.eventName != "cart.debug" })
    }
    views = listOf(
        InstrumentSelector.builder().setName("cart.adds").build() to View.builder().setAttributeFilter(setOf("app.screen.name")).build(),
    )
}
```

```swift
import OpenTelemetrySdk
import ReactNativeOpenTelemetryCore

RNOtel.start { c in
  c.spanProcessors = [MySpanProcessor()]
  c.logRecordProcessors = { sdkProcessor in
    [FilteringLogRecordProcessor(sdkProcessor) { $0.eventName != "cart.debug" }]
  }
  c.views = [
    (InstrumentSelector.builder().setInstrument(name: "^cart\\.adds$").build(),
     View.builder().addAttributeFilter { $0 == "app.screen.name" }.build()),
    (InstrumentSelector.builder().setInstrument(name: "^(?!cart\\.adds$)").build(), View.builder().build()),
  ]
}
```

`logRecordProcessors` is always a function here. As in JS, it gets the SDK's own exporting processor and returns the whole list, so without `sdkProcessor` in it no native log, crash or freeze is exported.

* **To change a log record**, call `setAttribute` on it in Kotlin, in a processor listed before `sdkProcessor`. In Swift each processor gets its own copy, so wrap `sdkProcessor` and pass the changed record on to it.
* **[Native crashes](#native-crashes) pass through your log record processors on the next launch**, before they are sent, and so do [app freezes](#app-freezes) on Android. A crash you drop is never sent, and the SDK then deletes its copy. Until that launch the copy stays in the app's private storage. Android keeps its own record of C and C++ crashes and freezes.
* **Your processors run on the thread that records**, often the main thread, so keep them fast. They must not fail: an exception in Kotlin reaches the code that records, and a trap in Swift, such as unwrapping `nil`, closes the app. Crashes don't carry the global attributes, so don't expect those. In Kotlin, a stored crash that a processor fails on is lost. In Swift, a trap on a stored crash closes the app on every launch, so test your processors with a crash.
* **In Kotlin, `FilteringLogRecordProcessor` doesn't pass on `forceFlush` and `shutdown`.** The SDK flushes its own processor anyway. To send logs to an exporter of your own, filter inside your processor instead, or its queued logs are lost when the app closes.
* **In Kotlin, two views that match the same metric** export it twice, once for each view. In Swift, match each metric with only one view, or its values can be doubled.
* **In Swift, once you set `views`, only metrics that match one are exported.** The last view in the example keeps all the others: its name pattern matches everything except `cart.adds`. A Swift view can't rename a counter.
* **In Swift, `setInstrument(name:)` is a regular expression** that matches any part of the name: write `^cart\\.adds$` for one metric.
* **A view for an instrument type changes the default aggregation**, such as the buckets of every histogram: `setType(InstrumentType.HISTOGRAM)` in Kotlin, `setInstrument(type: .histogram)` in Swift. In Swift, also add a plain view for each other type you use, such as `.counter`.
* **Exponential histograms** work in Kotlin. opentelemetry-swift offers no view for them.

### Limits (optional)

A span keeps 128 attributes, 128 events and 128 links, and each event and link 128 attributes. A log keeps 128 attributes. What is over the limit is dropped, and the span or log is exported with the number of dropped items. Change the limits with `spanLimits` and `logRecordLimits`, OpenTelemetry's own [span limits](https://opentelemetry.io/docs/specs/otel/trace/sdk/#span-limits) and [log record limits](https://opentelemetry.io/docs/specs/otel/logs/sdk/#logrecord-limits):

```js
startReactNativeSdk({
  spanLimits: { attributeCountLimit: 256, attributeValueLengthLimit: 4096 },
  logRecordLimits: { attributeValueLengthLimit: 4096 },
});
```

```kt
import io.opentelemetry.sdk.logs.LogLimits
import io.opentelemetry.sdk.trace.SpanLimits

RNOtel.start(this) {
    spanLimits = SpanLimits.builder().setMaxNumberOfAttributes(256).setMaxAttributeValueLength(4096).build()
    logRecordLimits = LogLimits.builder().setMaxAttributeValueLength(4096).build()
}
```

```swift
import OpenTelemetrySdk

RNOtel.start { c in
  c.spanLimits = SpanLimits().settingAttributeCountLimit(256).settingAttributeValueLengthLimit(4096)
  c.logRecordLimits = LogLimits(maxAttributeLength: 4096)
}
```

Set both to cover both. A short value length also cuts the stack trace of an error or crash.

The value length has no limit by default. `session.id` and the [global attributes](#global-attributes) count towards the limits, and a log that is over its limit loses them first.

### Metrics

With a `metrics` url set, every OpenTelemetry instrument works: counters, up-down counters, gauges, histograms and the observable ones. In Swift, build observable ones with `ofDoubles()`: with an `Int` they [export 0](#known-limitations).

```js
import { metrics } from '@opentelemetry/api';

const adds = metrics.getMeter('shop.cart').createCounter('cart.adds', { unit: '{item}' });
adds.add(1, { 'app.screen.name': 'Checkout' });
```

```kt
RNOtel.meter("shop.native").counterBuilder("native.taps").build().add(1)
```

```swift
var taps = RNOtel.meter("shop.native").counterBuilder(name: "native.taps").build()
taps.add(value: 1)
```

Metrics are exported every 60 seconds and when the app goes to the background (web: when the page is hidden), as running totals (cumulative temporality) unless you [choose delta](#delta-or-cumulative). Totals start from zero on each launch, and JS ones also on each JS reload. What was recorded since the last export is lost if the app is killed. On iOS that can include JS metrics recorded just before the app went to the background, because iOS may suspend JS before it hands them over.

* **Start the SDK first.** A meter requested before `startReactNativeSdk()` or `RNOtel.start` never records.
* **Name a metric in one place.** Don't create the same metric name in the same meter from both JS and native code: they would overwrite each other.
* **Metrics don't carry `session.id` or global attributes**, because each new value would create another time series. Add the attributes you want to group by yourself.
* **Keep attribute values few.** A metric holds 2,000 combinations of attributes per launch. JS and Android add the rest up in one series marked `otel.metric.overflow`; metrics recorded in Swift drop them.
* **[Sampling](#sampling) doesn't apply to metrics**: every session exports them, so totals stay complete.
* **Totals of different devices can get mixed up**, because no attribute identifies a device. If your backend needs one, set a `service.instance.id` that is unique per launch in `resourceAttributes`, at the cost of one series per launch, or export [deltas](#delta-or-cumulative) and add them up in your Collector.

#### Delta or cumulative

By default a counter exports its total since launch. With delta, it exports what was added since the last export. Choose delta when your backend supports it: totals of many devices can't be added up unless each device is a separate series, and deltas can.

```js
import { AggregationTemporality } from '@opentelemetry/sdk-metrics';

metrics: { url, temporalityPreference: AggregationTemporality.DELTA }
```

```kt
import io.opentelemetry.sdk.metrics.data.AggregationTemporality

metrics { url = URL; temporalityPreference = AggregationTemporality.DELTA }
```

```swift
metrics: .init(url: url, temporalityPreference: .delta)
```

Set it where you set the `url`. It covers counters and histograms; up-down counters stay totals, as [OpenTelemetry defines](https://opentelemetry.io/docs/specs/otel/metrics/sdk_exporters/otlp/#additional-environment-variable-configuration), and so do observable counters created in Swift. A gauge is exported only when it was recorded since the last export. Deltas recorded offline are stored and sent later. With [offline storage](#offline) off, and on web, an export that fails is lost for good, while a total is corrected by the next one.

### Logs

With a `logs` url set, send any log record with OpenTelemetry's own [Logging API](https://opentelemetry.io/docs/specs/otel/logs/api/). [Sampling](#sampling) doesn't apply: every session exports its logs.

```js
import { logs, SeverityNumber } from '@opentelemetry/api';

const logger = logs.getLogger('shop.checkout', '1.0.0');

logger.emit({
  body: 'order saved',
  severityNumber: SeverityNumber.INFO,
  attributes: {'order.id': 'o-123'},
});
```

Native code logs the same way, next to [`RNOtel.tracer`](#3-connect-js-and-native-spans-optional):

```kt
RNOtel.logger("shop.native").logRecordBuilder()
  .setSeverity(Severity.INFO)
  .setBody("saved")
  .emit()
```

```swift
RNOtel.logger("shop.native").logRecordBuilder()
  .setSeverity(.info)
  .setBody(.string("saved"))
  .emit()
```

Every record carries `session.id` and your [global attributes](#global-attributes), and one created inside a span carries that span's trace ID, so a backend can jump from the log to the work that caused it. An attribute set on the record wins over a global one with the same name.

* **In native code, start the SDK first.** A logger requested before `RNOtel.start` never records. A JS logger can be requested earlier and records once `startReactNativeSdk()` has run.
* **On Android and iOS, put nested data in the `body`.** An attribute must be a string, number, boolean or an array of one of them; others are dropped. A body can be anything JSON can hold, except that iOS drops `null` inside it.
* **iOS replaces `severityText`** with the name of the `severityNumber`, because opentelemetry-swift has no field for it.

### Errors

With `ErrorsInstrumentation` and a `logs` url, uncaught JS errors, render errors and unhandled promise rejections are exported as [`exception` log records](https://opentelemetry.io/docs/specs/semconv/exceptions/exceptions-logs/), whatever the sampling ratios are. An error thrown inside a span, including a press, carries that span's trace ID; so does a rejection, except on web. Your own `ErrorUtils` handler, the dev red box and `window.onerror` keep working.

On Android and iOS an uncaught error has the severity `FATAL`. A render error caught by an [error boundary](https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary) has the severity `ERROR`, and so does an unhandled rejection. On web, caught render errors [are not reported](#known-limitations).

To report an error you caught yourself, emit an `exception` record with the [Logging API](#logs):

```js
import { logs, SeverityNumber } from '@opentelemetry/api';

const logger = logs.getLogger('shop.checkout', '1.0.0');

try {
  await api.charge(cart);
} catch (error) {
  logger.emit({eventName: 'exception', severityNumber: SeverityNumber.ERROR, exception: error});
}
```

Don't throw the same error again afterwards: if nothing else catches it, the SDK reports it a second time.

On Android and iOS an uncaught error closes the app, so it is [stored](#offline) and sent first, for up to 2 seconds. Without a connection in that time it is sent on the next launch.

Hermes has a single handler for unhandled rejections: if another SDK in your app tracks them too, only the one started last reports them.

Release builds need a source map to [show files and lines](#readable-js-stack-traces).

### Readable JS stack traces

In a release build on Android and iOS, a JS stack trace has addresses in the bundle instead of files and lines: `parsePrice (address at index.android.bundle:1:624487)`. The source map of that exact bundle turns it into `price.ts:6`. Give each bundle an ID, and every error tells you which source map to use.

**1. Give the bundle an ID.** Run this before every release build and every over-the-air update:

```sh
node -p "'module.exports = ' + JSON.stringify(crypto.randomUUID())" > bundle-id.js
```

Commit the file once, so the app also runs in development. Set the ID in `index.js`, before `startReactNativeSdk`:

```js
import { setGlobalAttributes, startReactNativeSdk } from 'react-native-open-telemetry';
import bundleId from './bundle-id';

setGlobalAttributes({ 'app.debug.source_map_uuid': bundleId });
```

`setGlobalAttributes` puts it on every later span and log, errors included. Don't use the native `resourceAttributes` for it: an over-the-air update replaces the bundle, but not the native code.

**2. Keep the source map.** Android writes one by default. For iOS, add this line to `ios/.xcode.env`:

```sh
export SOURCEMAP_FILE="$PROJECT_DIR/main.jsbundle.map"
```

If Expo generates your `ios` folder, set the environment variable `SOURCEMAP_FILE=ios/main.jsbundle.map` for the build instead.

After the build, on the same machine, save the source map in a folder named after the ID. Next to it goes a small file that points to it, with the bundle's name as it appears in the stack trace. Then upload `source-maps` to your storage.

```sh
DIR=source-maps/$(node -p "require('./bundle-id')") && mkdir -p $DIR

# Android
cp android/app/build/generated/sourcemaps/react/release/index.android.bundle.map $DIR
echo '//# sourceMappingURL=index.android.bundle.map' > $DIR/index.android.bundle

# iOS
cp ios/main.jsbundle.map $DIR
echo '//# sourceMappingURL=main.jsbundle.map' > $DIR/main.jsbundle
```

**Expo Updates** names a downloaded bundle after its MD5 hash. After `eas update`, save the source maps from `dist` instead:

```sh
DIR=source-maps/$(node -p "require('./bundle-id')") && mkdir -p $DIR

for bundle in $(find dist/_expo/static/js -name '*.hbc'); do
  hash=$(openssl md5 -r $bundle | cut -d' ' -f1)
  cp $bundle.map $DIR
  echo "//# sourceMappingURL=$(basename $bundle).map" | tee $DIR/$hash $DIR/$hash.bundle
done
```

**3. Read a stack trace.** By hand, save it to a file and use the source map from the folder named after its `app.debug.source_map_uuid`:

```sh
npx metro-symbolicate source-maps/<id>/index.android.bundle.map < stacktrace.txt
```

Or let your Collector do it before the error reaches your backend, with [`groupbyattrs`](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/processor/groupbyattrsprocessor) and Honeycomb's open-source [`source_map_symbolicator`](https://github.com/honeycombio/opentelemetry-collector-symbolicator), which can also read source maps from S3 or Google Cloud Storage. The [Honeycomb Collector distribution](https://github.com/honeycombio/honeycomb-collector-distro) has both and works with any backend.

```yaml
processors:
  groupbyattrs:
    keys: [app.debug.source_map_uuid]
  source_map_symbolicator:
    local_source_maps:
      path: /source-maps

service:
  pipelines:
    logs:
      processors: [groupbyattrs, source_map_symbolicator]
```

Keep the order: `groupbyattrs` moves the ID to the resource, the only place `source_map_symbolicator` reads it. Add both to the `traces` pipeline too, for errors recorded on spans.

The original stack trace stays in `exception.stacktrace.original`. Read it there for [native Android crashes](#native-crashes), which the processor shortens, and for function names in Expo updates, which their source maps don't have.

### Native crashes

With `CrashInstrumentation` and a `logs` url, a crash in native code is stored on the device and exported the next time the app starts, as one [`app.crash` log record](https://github.com/open-telemetry/semantic-conventions-client-side/blob/main/docs/events/app.md#appcrash) with the severity `FATAL`. The record has the time, session and resource of the launch that crashed, so a crash in version 1.0 stays a crash in 1.0 even if the user has updated since.

| | Android | iOS |
| --- | --- | --- |
| Reported | uncaught Kotlin and Java exceptions, on any thread; crashes in C and C++ code, on Android 11 and later | signals, Mach exceptions, uncaught Objective-C and C++ exceptions |
| Not reported | crashes in C and C++ code on Android 8 to 10 | |
| `exception.type` | `java.lang.IllegalStateException`, or the signal: `SIGSEGV` | `EXC_BREAKPOINT (SIGTRAP)` |
| `exception.message` | `cart is empty`, or for C and C++ the reason: `null pointer dereference` | `MyApp/Cart.swift:42: Fatal error: cart is empty` |
| `exception.stacktrace` | the Java stack trace; if you shrink your app with R8, retrace it with your `mapping.txt`. For C and C++ see [below](#c-and-c-crashes-on-android) | a crash report in Apple's format; its frames are addresses, so symbolicate it with your app's dSYMs, whose UUIDs are listed under `Binary Images` |
| Also | `thread.id`, `thread.name`, `battery.percent`, `heap.free`, `storage.free`; for C and C++ `process.pid` | |
| Kept until the next start | about 10 MB of crashes; C and C++ crashes are kept by Android, which by default remembers the last 16 times the app closed | the last 5 crashes |

A fatal JS error is exported once, as the `exception` record above; without `ErrorsInstrumentation` it arrives as a crash. An app closed by the user or stopped by the system, for example for using too much memory, is not a crash. On Android, an `OutOfMemoryError` that leaves no memory to write the record is not reported. Crashes wait for the next start however long it takes; from then on they are sent like other logs, for up to 18 hours. They are part of what is stored [offline](#offline), so turning `diskBuffering` off also turns them off. If you stop listing `CrashInstrumentation` and `AnrInstrumentation`, stored crashes are deleted.

It runs next to Sentry and Firebase Crashlytics: each gets its own report.

#### C and C++ crashes on Android

These reports come from Android itself, which records why an app closed. Android 12 and later also keep the stack. Android 11 doesn't, so the record has only the signal and the time. Android keeps a limited number of reports for all apps on the device, so a crash can also arrive without its stack on newer versions.

The stack lists addresses. To turn them into function names and line numbers, save `exception.stacktrace` (or `exception.stacktrace.original`, if your Collector [symbolicates](#readable-js-stack-traces) JS errors) to a file and run [`ndk-stack`](https://developer.android.com/ndk/guides/ndk-stack) from the Android NDK, with the libraries of that build before they were stripped:

```sh
ndk-stack -sym android/app/build/intermediates/merged_native_libs/release/mergeReleaseNativeLibs/out/lib/arm64-v8a -i crash.txt
```

Keep that folder for every version you release; the `ABI` line in the stack says which subfolder of `lib` to use: `arm64-v8a` for `arm64`, `armeabi-v7a` for `arm32`. React Native and Hermes are published without these symbols, so their frames show only the function names Android could read.

### App freezes

With `AnrInstrumentation`, when the main thread is stuck for 5 seconds, one `device.anr` log record with the severity `ERROR` is exported. Like crashes, it needs a `logs` url and `diskBuffering`. It has the session and resource of the launch that froze.

| | Android 11 and later | iOS |
| --- | --- | --- |
| Reported when | Android gets no answer to input for 5 seconds, such as a touch, a key press or a window that gains focus, and says that the app isn't responding. Android 11 to 13 don't tell why, so a visible app whose service or broadcast receiver takes too long is reported there too | the main thread is stuck for 5 seconds, touched or not |
| Exported | the next time the app starts | right away, or on the next start if the app is closed first |
| `exception.type` | `anr` | `anr` |
| `exception.message` | Android's reason: `Input dispatching timed out (… Waited 5001ms for MotionEvent)`. Android 11 to 13 don't pass it on, so it is missing there | `Hang detected at MyApp + 3950136`: the first frame that isn't in an iOS library, so it can also name a framework inside your app, such as `React` |
| `exception.stacktrace` | what the main thread was doing after 5 seconds, as Android writes it; if you shrink your app with R8, retrace it with your `mapping.txt` | what the main thread was doing after 5 seconds; its frames are addresses, so symbolicate it with your app's dSYMs, whose UUIDs are listed under `Binary Images` |
| Time of the record | when Android saved the stack | when the freeze began |
| `process.pid` | the process that froze | |

A freeze that lasts longer is still one record, and it is reported whether the app recovers or is closed. On Android, a launch that freezes more than once gives one record, because Android keeps one stack per launch, and a launch that later ends with a [C or C++ crash](#c-and-c-crashes-on-android) gives only the crash.

Not reported: freezes in the background, freezes while a debugger is attached (on Android, in any debuggable build), and a busy JS thread, because the main thread still reacts.

### App start

How long do people wait for your app? `AppStartInstrumentation` measures the native part for you. Only you know when *your* app is ready, so you say when:

```js
import { markAppReady } from 'react-native-open-telemetry';

markAppReady();
```

Call it once people can use your first screen, not while rendering. Two common places:

```jsx
function HomeScreen() {
  useLayoutEffect(markAppReady, []); // the first screen is laid out
}
```

```js
await restoreSession();
SplashScreen.hide();
markAppReady(); // everything the app waited for is done
```

Only the first call after the SDK has started counts, also when the JS reloads (after an over-the-air update, for example). So several screens can call it when any of them can open first.

| Span | Starts when | Ends when | You write |
| --- | --- | --- | --- |
| `app.start` (iOS) | the process starts | the first native frame is drawn | nothing |
| `AppStart` (Android) | the SDK starts | the activity has resumed | nothing |
| `js.bundle` (Android and iOS) | React Native starts running your JS bundle | its top-level code has run once, **before** React renders anything | `markAppReady()` |
| `app.ready`, the total | the process starts | you call `markAppReady()` | `markAppReady()` |

```
app.start   ████████████████                 native, automatic
js.bundle                  ██████████        your JS loads
app.ready   ██████████████████████████████   the whole wait
```

For the native spans, [start the SDK in native code](#1-start-the-native-sdk-recommended) and list `AppStartInstrumentation` there.

`markAppReady()` records nothing when nobody waited for the whole start: the app has been in the background since, it was started there (by a push notification, for example), or it started more than 60 seconds ago. On web, the start is the page load, and a hidden tab counts as the background.

**Reading the numbers**

* **Chart the total.** It means the same on Android and iOS. The native spans don't, because they end at different points.
* **Use the other spans to see where the time went.** A gap in the trace is time too: before `js.bundle` React Native is starting its JS engine, after it React is rendering your screen.
* **`js.bundle` can be short.** React Native CLI apps load most modules during the first render (`inlineRequires`), so that time comes after `js.bundle`; Expo apps load them inside it.
* **Don't add them up.** They overlap.

`app.start` and `AppStart` are OpenTelemetry's names. It has none for `js.bundle` and `app.ready`, so those are ours.

**Your own spans.** `getAppStart()` returns when the process started and the native span to use as a parent, or `undefined` in the cases above:

```js
const { startTime, context } = getAppStart() ?? {};
if (startTime) tracer.startSpan('home.data_loaded', { startTime }, context).end();
```

**Cold and warm starts** are labelled by OpenTelemetry, and mean different things per platform:

| | New process | Back from the background |
| --- | --- | --- |
| **Android** (`start.type`) | always `cold` | `AppStart` span, `hot`, or `warm` if Android had closed the activity |
| **iOS** (`app.start.type`) | `cold` if the app's code had to be read from disk, otherwise `warm`; `prewarmed` if iOS started the app ahead of time | `app.resume` span |

### Foreground and background

With `LifecycleInstrumentation` and a `logs` url, every change is a [`device.app.lifecycle`](https://github.com/open-telemetry/semantic-conventions-client-side) event on Android and iOS. `android.app.state` or `ios.app.state` is `foreground` or `background`, and the event carries the session and your global attributes. The first `foreground` is the start of the app.

### Sessions

Every span carries `session.id`, and `session.previous_id` once a session has rotated. Native owns the session; JS reads it. A new session starts on cold launch (web: kept in `localStorage` across reloads), after the app was in the background (web: tab hidden) for `backgroundInactivityTimeout` (default 15 min), and when it is older than `maxLifetime` (default 4 h).

```kt
RNOtel.start(this) { session { backgroundInactivityTimeout = 5.minutes; maxLifetime = 1.hours } }
```

```swift
RNOtel.start { c in c.session = .init(backgroundInactivityTimeout: 5 * 60, maxLifetime: 60 * 60) }
```

```js
startReactNativeSdk({ session: { backgroundInactivityTimeout: 5 * 60_000, maxLifetime: 60 * 60_000 } }); // ms
```

`session.id` is an uppercase UUID on every platform. OpenTelemetry's own tools can read the same session: on Android pass `RNOtel.sessionProvider` (opentelemetry-android's `SessionProvider`); on iOS it is registered with opentelemetry-swift's `SessionManagerProvider`, which its `SessionSpanProcessor` and `SessionLogRecordProcessor` use by default.

**To count sessions**, list `SessionInstrumentation` and set a `logs` url. Every new session then sends a [`session.start`](https://github.com/open-telemetry/semantic-conventions-client-side/blob/main/docs/events/session.md) event, so the number of sessions is the number of these events. When a session is replaced while the app runs, `session.end` is sent for it first, and the new `session.start` names it in `session.previous_id`.

```js
import { SessionInstrumentation } from 'react-native-open-telemetry/session';

startReactNativeSdk({ instrumentations: [new SessionInstrumentation()] }); // in Kotlin and Swift: SessionInstrumentation()
```

* **A session has no `session.end` when the app is closed or killed, or its last page is closed.** Its last record tells you when it was last active.
* **A JS or page reload sends nothing**, because the session goes on. On web, tabs of the same site share one session.
* **On iOS, use `RNOtel.logger` for your own logs.** `SessionInstrumentation`, `CrashInstrumentation` and `AnrInstrumentation` take opentelemetry-swift's global logger provider, and keep only their own records.
* **[Sampling](#sampling) doesn't apply**: every session sends its events.

### Sampling

`session.sampleRatio` keeps or drops whole sessions, and `traceRatio` keeps a share of the traces in the kept sessions. Both go from 0 to 1 and default to 1. Set them where you init the SDK; JS follows native.

```kt
RNOtel.start(this) { session { sampleRatio = 0.25 }; traceRatio = 0.1 }
```

```swift
RNOtel.start { c in c.session = .init(sampleRatio: 0.25); c.traceRatio = 0.1 }
```

```js
startReactNativeSdk({ session: { sampleRatio: 0.25 }, traceRatio: 0.1 });
```

With the ratios, child spans always follow their parent, across JS and native, so a trace that is open when the session changes is kept or dropped as a whole. On iOS, `traceRatio` always keeps a new native trace that links to a sampled span (opentelemetry-swift's own rule).

To drop spans that JS starts by name or by the attributes they start with, pass an OpenTelemetry [sampler](https://opentelemetry.io/docs/specs/otel/trace/sdk/#sampler):

```js
import { SamplingDecision } from '@opentelemetry/sdk-trace';

const dropPolling = {
  shouldSample: (context, traceId, name) => ({
    decision: name === 'poll' ? SamplingDecision.NOT_RECORD : SamplingDecision.RECORD_AND_SAMPLED,
  }),
};

startReactNativeSdk({ sampler: dropPolling });
```

For spans that native code starts, set `sampler` in `RNOtel.start` to a `Sampler` of opentelemetry-java or opentelemetry-swift:

```kt
RNOtel.start(this) { sampler = DropPolling() }
```

```swift
RNOtel.start { c in c.sampler = DropPolling() }
```

These rules hold for both:

* **It works together with the ratios.** It is asked only about spans they keep, so it can drop more but never bring one back.
* **The spans inside a dropped span are dropped too**, across JS and native. Errors inside it are still reported. A dropped request still sends `traceparent`, marked as not sampled, so your server may drop its part too.
* **It decides when a span starts**, so it can't see the duration or the status. To skip requests by URL, use `ignoreUrls`, which sends no `traceparent`.
* **It must not throw**: the error reaches the code that starts the span.

### Consent

Start native on every launch, and JS once the user has agreed. When they withdraw, call `shutdown()`.

```js
let sdk = hasAgreed ? startReactNativeSdk(config) : undefined;

const onAgree = () => { sdk = startReactNativeSdk(config); };
const onWithdraw = () => sdk?.shutdown();
```

**Native collects and sends what you listed there before the user answers**, and keeps doing so if they decline. With every native instrumentation on, that is:

* how long the app took to start, and when it goes to the background and comes back
* requests made by native code: all `URLSession` requests on iOS, only the clients you wrapped on Android
* native crashes and app freezes
* the spans, logs and metrics you record in native code yourself
* with each of them, a random `session.id`, and the device model, OS and app version

Nothing from JS is collected until you start it: no spans, logs, metrics, errors, presses or screens.

**To collect nothing before consent**, start native only when the answer stored on an earlier launch is yes. Store it where native code can read it, such as `SharedPreferences` or `UserDefaults`. When the user first agrees, JS starts native too, so give it the full config, native [instrumentations](#instrumentations) included. That launch has no native [app start](#app-start) spans; later ones do.

`shutdown()` stops everything, in JS and native code: spans, logs, metrics, crash and freeze reports and the `traceparent` header on requests.

* **What was queued is sent first.** What can't be sent then is deleted from the device. This can take a few seconds; if the app is closed before the promise resolves, the rest stays [stored](#offline) and is sent the next time the SDK starts.
* **Call it from JS.** Native code has no `shutdown()` of its own yet.
* **It lasts until the app restarts.** Starting the SDK again before that has no effect, and native starts again on the next launch unless your code skips it.
* **The SDK does not store the answer.** Keep it in your app, and check it on every launch.

### Offline

On Android and iOS, spans, logs and metrics are written to disk before they are sent, and deleted once the server has answered. What could not be sent is sent later or on the next launch, with the session and resource it was recorded with. It is on by default; turn it off where you init the SDK:

```kt
RNOtel.start(this) { diskBuffering { enabled = false } }
```

```swift
RNOtel.start { c in c.diskBuffering = .init(enabled: false) }
```

```js
startReactNativeSdk({ diskBuffering: { enabled: false } }); // no effect on web
```

Each signal keeps about 10 MB for up to 18 hours, unencrypted in the app's cache folder: once it holds more, a new batch (4 MB at most) replaces the oldest. Android can hold more for a while, because each new batch removes only one old one. What cannot be stored, for example on a full disk, is sent directly, and lost if that fails. Starting the SDK with `diskBuffering` off deletes what earlier launches stored, crash reports included, without sending it; from JS, this needs an export `url`.

Spans and logs reach the disk within 5 seconds, metrics within 60 seconds, and all of them when the app goes to the background (JS metrics on iOS: [if there is time](#metrics)): what is newer is lost if the app is killed. If the app is killed between a send and its answer, that batch is sent twice.

### Network

`NetworkInstrumentation` records a client span per request and adds trace headers to it. Requests to `ignoreUrls` create no span and carry no trace headers. `propagateTraceHeaderCorsUrls` lists the URLs that receive them: `traceparent`, and `baggage` when your code has set some. Without it, every URL does on Android and iOS; list your own servers to keep trace IDs away from third parties. On web the page's own origin always receives it, and nothing else does unless listed. Set both where you init the SDK; JS follows native.

```kt
RNOtel.start(this) { ignoreUrls = listOf("*/health"); propagateTraceHeaderCorsUrls = listOf("https://api.my-app.com/*") }
```

```swift
RNOtel.start { c in c.ignoreUrls = ["*/health"]; c.propagateTraceHeaderCorsUrls = ["https://api.my-app.com/*"] }
```

```js
startReactNativeSdk({ ignoreUrls: ['*/health'], propagateTraceHeaderCorsUrls: ['https://api.my-app.com/*'] });
```

An entry must match the whole URL, and `*` stands for any characters, `/` included. The export URLs are never traced.

**Baggage** is data your servers receive with each request, such as a tenant. Set it with OpenTelemetry's [Baggage API](https://opentelemetry.io/docs/concepts/signals/baggage/):

```js
import { context, propagation } from '@opentelemetry/api';

const baggage = propagation.createBaggage({ tenant: { value: 'acme' } });
context.with(propagation.setBaggage(context.active(), baggage), () => fetch('https://api.my-app.com/orders'));
```

`propagators` changes which headers JS requests carry. It takes OpenTelemetry's [propagators](https://opentelemetry.io/docs/specs/otel/context/api-propagators/) and replaces the default, Trace Context and Baggage. An empty list sends no headers:

```js
import { W3CTraceContextPropagator } from '@opentelemetry/core';

startReactNativeSdk({ propagators: [new W3CTraceContextPropagator()] }); // no baggage
```

For requests made by native code, set it in `RNOtel.start`:

```kt
// in RNOtel.start(this) { … }
propagators = ContextPropagators.create(W3CTraceContextPropagator.getInstance())
```

```swift
var propagators = DefaultContextPropagators()
propagators.addTextMapPropagator(textFormat: W3CTraceContextPropagator())
c.propagators = propagators
```

In Swift this also replaces the propagators registered with `OpenTelemetry.registerPropagators`. For more than one, use `DefaultContextPropagators(textPropagators:baggagePropagator:)`, because a second `addTextMapPropagator` has no effect.

**Requests made by native code** are traced too. On iOS, `NetworkInstrumentation` in Swift covers `URLSession`: nothing to wrap, and requests of third-party SDKs are included, so set the lists above if you don't want them. The request is a child of the active span:

```swift
try await RNOtel.tracer("payments").spanBuilder(spanName: "pay").withActiveSpan { _ in
  try await URLSession.shared.data(for: request)
}
```

For work started from JS, add `.setParent(context)` with the context from `RNOtel.contextFrom(traceparent:)`. `<Image>` loads are not traced, and a background `URLSession` transfer loses its span if the app is terminated before it finishes.

On Android you wrap the client. `RNOtel.callFactory` returns an OkHttp `Call.Factory`, which Retrofit accepts too:

```kt
val http = RNOtel.callFactory(OkHttpClient())
http.newCall(request).enqueue(callback)
```

The request is a child of the span that is current where `newCall` runs. For work started from JS, make its context current with `RNOtel.contextFrom(traceparent).makeCurrent().use { … }`. React Native's and Expo's own clients are left alone: their JS requests are already traced, and their images and WebSockets are not.

### Navigation (optional)

`NavigationInstrumentation` records a `navigation` span each time the focused screen changes, from the navigation action to the new screen being rendered and focused (transition animations are not included). It also sets `app.screen.name` as a global attribute, so every later JS and native span carries the current screen. The previous screen is in `com.callstack.navigation.previous_screen`.

Like any OpenTelemetry span, it is a child of the active span: with React Navigation, open a screen from inside a press span and both are in one trace. With no active span, it starts its own trace. Expo Router (SDK 58) always starts a new trace, see [Known limitations](#known-limitations).

Add it to `instrumentations`, then register the navigation container's ref:

```js
// telemetry.js, imported first in index.js
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { NavigationInstrumentation } from 'react-native-open-telemetry/navigation';

export const navigation = new NavigationInstrumentation();
startReactNativeSdk({ instrumentations: [navigation] });
```

Apps that don't import `react-native-open-telemetry/navigation` bundle none of it, and it never imports a navigation library.

**React Navigation**

```jsx
import { useEffect } from 'react';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { navigation } from './telemetry';

function App() {
  const ref = useNavigationContainerRef();
  useEffect(() => navigation.registerNavigationContainer(ref), [ref]);
  return <NavigationContainer ref={ref}>{/* navigators */}</NavigationContainer>;
}
```

**Expo Router** (`app/_layout.tsx`)

```jsx
import { useEffect } from 'react';
import { Stack, unstable_enablePerformanceIntegration, useNavigationContainerRef } from 'expo-router';
import { navigation } from '../telemetry';

unstable_enablePerformanceIntegration();

export default function Layout() {
  const ref = useNavigationContainerRef();
  useEffect(() => navigation.registerNavigationContainer(ref), [ref]);
  return <Stack />;
}
```

From SDK 58, Expo Router reports when a navigation started only through this experimental integration. Without it, navigation spans have no duration.

The screen name is the path of route names, never param values: `Details`, `Main/Details`, `users/[id]`.

### User actions (optional)

`UserActionInstrumentation` starts a trace for every press and long press. Requests, navigations and spans started by `onPress` or `onLongPress`, also after an `await`, are part of it. Components rendered before the SDK starts are not covered.

```js
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { UserActionInstrumentation } from 'react-native-open-telemetry/user-action';

startReactNativeSdk({ instrumentations: [new UserActionInstrumentation()] });
```

The `app.widget.click` span starts when the finger leaves the screen, `app.widget.longpress` when the hold completes. Both end when the handler returns, so they also show how long a busy JS thread kept the user waiting. Work that the handler awaits is in its child spans. When the handler throws, the span has the status `ERROR`. An `async` handler rejects after its span has ended, so that span keeps its status.

`app.widget.id` is the `testID`. `app.widget.name` is the accessibility label. Components without one have no name, unless you also record their visible text:

```js
new UserActionInstrumentation({ captureWidgetText: true })
```

That is all the text inside the component, so it can be long and contain personal data, such as a row with a person's name. If your accessibility labels contain personal data too, turn names off, visible text included, with `captureWidgetName: false`.

It covers `Pressable`, `Button`, the `Touchable*` components and `Text`, also inside libraries that use them. Taps that focus a `TextInput` are not recorded.

### Render (optional)

`RenderProfiler` measures React renders with React itself. Each commit that renders a profiled subtree is one `app.component.render` span, `app.component.phase` is `mount` or `update`, and `app.component.changed_props` lists the keys of the wrapped element whose values changed (`app.component.name` only when you pass `name`).

```jsx
import { RenderProfiler } from 'react-native-open-telemetry/render';
import { RenderInstrumentation } from 'react-native-open-telemetry/render';

startReactNativeSdk({ instrumentations: [new RenderInstrumentation()] });

function Checkout() {
  return (
    <RenderProfiler name="Checkout">
      <OrderList items={items} />
    </RenderProfiler>
  );
}
```

Render spans parent through the ambient context: a render caused by a traced press nests under the press span. Renders whose context was lost, such as state set after an `await`, become roots of their own trace.

`minDurationMs` drops renders shorter than a threshold; the default is `16`, one frame, so the waterfall shows the slow parts. Pass `0` to record every render. `requireParent: true` drops the parentless roots.

Debug builds report with no setup. Release builds have React's profiler stripped from the renderer, so they need [@callstack/inspector](https://github.com/callstackincubator/inspector), Callstack's release profiling shim:

1. `npm install @callstack/inspector`
2. Import it first in your entry file: `import '@callstack/inspector';`
3. Wrap your Metro config: `module.exports = withInspector(config, true);` with `const { withInspector } = require('@callstack/inspector/metro');`

Without that setup, release builds report nothing and the SDK warns once at first mount. With it, every render number is a profiling-build number, slightly inflated by the profiling renderer, like React's profiling builds on web. Web release builds have no equivalent yet and stay silent.

### 3. Connect JS and Native spans (optional)

Pass a W3C `traceparent` across your own native module. Parent the native span with `RNOtel.contextFrom(traceparent)`, or return `RNOtel.traceparentOf(span)` to JS to continue from native.

```ts
const { traceId, spanId, traceFlags } = span.spanContext();
MyNative.doWork(`00-${traceId}-${spanId}-${traceFlags.toString(16).padStart(2, '0')}`);
```

```kt
RNOtel.tracer("my.module").spanBuilder("native.work").setParent(RNOtel.contextFrom(traceparent)).startSpan()
```

## Try it locally

Run the official OpenTelemetry Collector with Jaeger:

```sh
docker compose -f example/collector/docker-compose.yaml up
```

Point `url` at `http://localhost:4318/v1/traces` (`10.0.2.2` on the Android emulator) and open Jaeger at http://localhost:16686.

### VictoriaLogs, Tempo and Prometheus

[This Collector config](example/backends/otel-collector-config.yaml) sends logs to VictoriaLogs, traces to Tempo and metrics to Prometheus. It adds up the counters and histograms of all devices, so export metrics as [deltas](#delta-or-cumulative). Our tests run it against the versions in the [compose file](example/backends/docker-compose.yaml):

```sh
docker compose -f example/backends/docker-compose.yaml up
```

Open [Grafana](http://localhost:3000/explore), pick a data source and ask:

| To find | Data source | Query |
| --- | --- | --- |
| crashes; also `exception` and `device.anr` | VictoriaLogs | `event_name:="app.crash"` |
| all logs of a session | VictoriaLogs | `"session.id":="…"` |
| traces of a session | Tempo | `{ span.session.id = "…" }` |
| a counter, over all devices | Prometheus | `sum(last_over_time(cart_adds_total[1d]))` |

Open a log to follow it to its trace, or to the traces of its session.

For the share of sessions without a crash, list `SessionInstrumentation`, `CrashInstrumentation` and `ErrorsInstrumentation`, and ask VictoriaLogs with the query type **Instant**:

```
"os.name":* event_name:in("session.start", "app.crash", "exception")
  | stats count_uniq("session.id") sessions, count_uniq("session.id") if (severity_number:=21) crashed
  | math 1 - crashed / sessions as crash_free
```

`crash_free` goes from 0 to 1. Severity 21 is `FATAL`: a native crash, or a JS error that closed the app. `"os.name":*` leaves out web, where nothing closes the app. Native crashes are sent on the next launch, so the share of the last hours can still go down.

## Known limitations

* Work batched through a shared queue (React's scheduler, debounce/throttle helpers) can get the wrong parent. Bind it yourself with `context.with(...)`.
* `setInterval` ticks start a new trace.
* **Expo Router** (SDK 58) queues navigations in React state and runs them later, so the active span is lost: the `navigation` span and the new screen's first spans start new traces, even when a press span opened the screen. To see one flow together, search by `session.id`; in a Grafana dashboard, query each trace in one Traces panel and add the Merge transformation. If you sample, use `session.sampleRatio` instead of `traceRatio`, so related traces are kept or dropped together.
* **React Navigation**: when a screen is opened from inside an effect (such as a redirect in `useEffect`), spans started in the new screen's first effects still carry the previous `app.screen.name`. Opening it from a press or after an `await` is not affected.
* **App start**: the native spans need the SDK to be started in native code. Started from JS, `app.ready` still has the real start time, and starts its own trace. On Android it then can't tell that a push started the app shortly before someone opened it, so those starts look too long. Android records no `AppStart` when a push started the app, or for a return once the app has opened a second activity (an image picker or a login screen from a library, for example), and on a return its `app.screen.name` is the activity, not your screen. On iOS, OpenTelemetry's app start uses the provider registered with `OpenTelemetry.registerTracerProvider`: the SDK registers itself, and with a provider of your own there are no native spans from this SDK.
* **User actions**: `react-native-gesture-handler` buttons and, on web, `<Text onPress>` are not traced.
* **Errors**: on web, a render error caught by an error boundary is not reported, because React only prints it to the console. [Report it yourself](#errors) in your boundary's `componentDidCatch`, on web only: on Android and iOS it would be reported twice.
* **Metrics**: on iOS, observable instruments created in native code export 0 when they record an `Int`; use `ofDoubles()`. On Android, a histogram whose `min` or `max` is 0 is exported without that field, unless `diskBuffering` is off, and one made by a view from an up-down counter or a gauge is exported with a `sum` of 0.
* **iOS** doesn't export span/link `flags`, `traceState`, the scope `schemaUrl` and how many attributes of an event, a link or a log were [dropped](#limits-optional), and times are rounded to ~240 ns. Both come from [opentelemetry-swift](https://github.com/open-telemetry/opentelemetry-swift).

## Contributing

See the [contributing guide](CONTRIBUTING.md) to learn how to contribute to the repository and the development workflow.

## License

MIT

---

Made with [create-react-native-library](https://github.com/callstack/react-native-builder-bob)
