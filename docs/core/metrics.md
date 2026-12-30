# Metrics

> **OpenTelemetry docs:** [What are metrics?](https://opentelemetry.io/docs/concepts/signals/metrics/) · [JS](https://opentelemetry.io/docs/languages/js/instrumentation/) · [Java and Kotlin](https://opentelemetry.io/docs/languages/java/api/) · [Swift](https://opentelemetry.io/docs/languages/swift/instrumentation/) · [Specification](https://opentelemetry.io/docs/specs/otel/metrics/api/)

With a `metrics` url set, every instrument of OpenTelemetry's [Metrics API](https://opentelemetry.io/docs/specs/otel/metrics/api/) works: counters, up-down counters, gauges, histograms and the observable ones. In Swift, build observable ones with `ofDoubles()`: with an `Int` they [export 0](#known-limitations).

```ts
import { metrics } from '@opentelemetry/api';

const adds = metrics
  .getMeter('shop.cart')
  .createCounter('cart.adds', { unit: '{item}' });
adds.add(1, { 'app.screen.name': 'Checkout' });
```

```kt
val taps = RNOtel.meter("shop.native")
    .counterBuilder("native.taps")
    .build()

taps.add(1)
```

```swift
var taps = RNOtel.meter("shop.native")
  .counterBuilder(name: "native.taps")
  .build()

taps.add(value: 1)
```

Metrics are exported every 60 seconds and when the app goes to the background (web: when the page is hidden), as running totals (cumulative temporality) unless you [choose delta](#delta-or-cumulative). Totals start from zero on each launch, and JS ones also on each JS reload. What was recorded since the last export is lost if the app is killed. On iOS that can include JS metrics recorded just before the app went to the background, because iOS may suspend JS before it hands them over.

* **Start the SDK first.** A meter requested before `startReactNativeSdk()` or `RNOtel.start` never records.
* **Name a metric in one place.** Don't create the same metric name in the same meter from both JS and native code: they would overwrite each other.
* **Metrics don't carry `session.id` or global attributes**, because each new value would create another time series. Add the attributes you want to group by yourself.
* **Keep attribute values few.** A metric holds 2,000 combinations of attributes per launch. JS and Android add the rest up in one series marked `otel.metric.overflow`; metrics recorded in Swift drop them.
* **[Sampling](processing.md#sampling) doesn't apply to metrics**: every session exports them, so totals stay complete.
* **Totals of different devices can get mixed up**, because no attribute identifies a device. If your backend needs one, set a `service.instance.id` that is unique per launch in `resourceAttributes`, at the cost of one series per launch, or export [deltas](#delta-or-cumulative) and add them up in your Collector.

## Delta or cumulative

By default a counter exports its total since launch. With delta, it exports what was added since the last export. Choose delta when your backend supports it: totals of many devices can't be added up unless each device is a separate series, and deltas can.

```ts
import { AggregationTemporality } from '@opentelemetry/sdk-metrics';

startReactNativeSdk({
  exportConfig: {
    metrics: {
      url: 'https://my-collector.com:4318/v1/metrics',
      temporalityPreference: AggregationTemporality.DELTA,
    },
  },
});
```

```kt
import io.opentelemetry.sdk.metrics.data.AggregationTemporality

RNOtel.start(this) {
    export {
        metrics {
            url = "https://my-collector.com:4318/v1/metrics"
            temporalityPreference = AggregationTemporality.DELTA
        }
    }
}
```

```swift
RNOtel.start { c in
  c.export = .init(
    metrics: .init(
      url: "https://my-collector.com:4318/v1/metrics",
      temporalityPreference: .delta
    )
  )
}
```

![A counter that gets 3, 2 and 4 in three minutes: cumulative exports 3, 5 and 9, delta exports 3, 2 and 4](../images/metrics.svg)

Set it where you set the `url`. It covers counters and histograms; up-down counters stay totals, as [OpenTelemetry defines](https://opentelemetry.io/docs/specs/otel/metrics/sdk_exporters/otlp/#additional-environment-variable-configuration), and so do observable counters created in Swift. A gauge is exported only when it was recorded since the last export. Deltas recorded offline are stored and sent later. With [offline storage](privacy-and-offline.md#offline) off, and on web, an export that fails is lost for good, while a total is corrected by the next one.

## Known limitations

* On iOS, observable instruments created in native code export 0 when they record an `Int`; use `ofDoubles()`. On Android, a histogram whose `min` or `max` is 0 is exported without that field, unless `diskBuffering` is off, and one made by a view from an up-down counter or a gauge is exported with a `sum` of 0.
