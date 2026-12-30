# Sampling and processing

> **OpenTelemetry docs:** [What is sampling?](https://opentelemetry.io/docs/concepts/sampling/) · [Java SDK](https://opentelemetry.io/docs/languages/java/sdk/) · Specification: [traces](https://opentelemetry.io/docs/specs/otel/trace/sdk/), [metrics](https://opentelemetry.io/docs/specs/otel/metrics/sdk/), [logs](https://opentelemetry.io/docs/specs/otel/logs/sdk/)

Send less, or change what is sent.

## Sampling

Sampling sends fewer traces. Logs, errors, crashes, session events and metrics are always sent.

`session.sampleRatio` keeps or drops all traces of a session, and `traceRatio` keeps a share of the traces in the kept sessions. Both go from 0 to 1 and default to 1. Set them where the SDK starts. After a native start, the values from JS are ignored.

```kt
RNOtel.start(this) {
    session {
        sampleRatio = 0.25
    }
    traceRatio = 0.1
}
```

```swift
RNOtel.start { c in
  c.session = .init(sampleRatio: 0.25)
  c.traceRatio = 0.1
}
```

```ts
startReactNativeSdk({
  session: {
    sampleRatio: 0.25,
  },
  traceRatio: 0.1,
});
```

For example, with one session in four and one trace in ten:

![Four sessions with ten traces each. One session is kept, and one of its traces is sent](../images/sampling.svg)

With the ratios, child spans always follow their parent, across JS and native, so a trace that is open when the session changes is kept or dropped as a whole. On iOS, `traceRatio` always keeps a new native trace that links to a sampled span (opentelemetry-swift's own rule).

To drop spans that JS starts by name or by the attributes they start with, pass an OpenTelemetry [sampler](https://opentelemetry.io/docs/specs/otel/trace/sdk/#sampler):

```ts
import { SamplingDecision, type Sampler } from '@opentelemetry/sdk-trace';

const dropPolling: Sampler = {
  shouldSample: (context, traceId, name) => ({
    decision:
      name === 'poll'
        ? SamplingDecision.NOT_RECORD
        : SamplingDecision.RECORD_AND_SAMPLED,
  }),
};

startReactNativeSdk({ sampler: dropPolling });
```

For spans that native code starts, set `sampler` in `RNOtel.start` to a `Sampler` of opentelemetry-java or opentelemetry-swift:

```kt
RNOtel.start(this) {
    sampler = DropPolling()
}
```

```swift
RNOtel.start { c in
  c.sampler = DropPolling()
}
```

These rules hold for both:

* **It works together with the ratios.** It is asked only about spans they keep, so it can drop more but never bring one back.
* **The spans inside a dropped span are dropped too**, across JS and native. Errors inside it are still reported. A dropped request still sends `traceparent`, marked as not sampled, so your server may drop its part too.
* **It decides when a span starts**, so it can't see the duration or the status. To skip requests by URL, use `ignoreUrls`, which sends no `traceparent`.
* **It must not throw**: the error reaches the code that starts the span.

## Processors and views

Set these where the telemetry is recorded: `startReactNativeSdk` covers what JS records, including what the [instrumentations](../instrumentations/README.md) you list there record, and `RNOtel.start` covers [what native code records](#in-native-code). To cover both, set both.

Change what JS records before it is exported, or send it somewhere else too, with OpenTelemetry's own [span processors](https://opentelemetry.io/docs/specs/otel/trace/sdk/#span-processor), [log record processors](https://opentelemetry.io/docs/specs/otel/logs/sdk/#logrecordprocessor) and [metric views](https://opentelemetry.io/docs/specs/otel/metrics/sdk/#view):

The `@opentelemetry/sdk-*` packages are installed with this one. If you use pnpm, add the ones you import to your app.

```ts
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { createDenyListAttributesProcessor } from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace';

const redactEmail: LogRecordProcessor = {
  onEmit(record) {
    if (record.attributes['user.email'])
      record.setAttribute('user.email', '[redacted]');
  },
  forceFlush: async () => {},
  shutdown: async () => {},
};

startReactNativeSdk({
  spanProcessors: [new BatchSpanProcessor({ exporter: new ConsoleSpanExporter() })],
  logRecordProcessors: [redactEmail],
  views: [
    {
      instrumentName: 'cart.adds',
      attributesProcessors: [createDenyListAttributesProcessor(['user.id'])],
    },
  ],
});
```

![A log record with an email address goes in, and leaves the device with user.email set to [redacted]](../images/redaction.svg)

To drop logs or errors, pass a function instead of a list. It gets the SDK's own exporting processor, which you wrap in a `FilteringLogRecordProcessor`. Return `true` to keep a record:

```ts
import {
  FilteringLogRecordProcessor,
  startReactNativeSdk,
} from 'react-native-open-telemetry';

startReactNativeSdk({
  logRecordProcessors: sdkProcessor => [
    new FilteringLogRecordProcessor(
      sdkProcessor,
      record => record.attributes['exception.message'] !== 'Network request failed',
    ),
  ],
});
```

A filtered record is never stored or sent. The function returns the whole list: without `sdkProcessor` in it, the SDK exports no JS logs or errors, and with it twice, it exports them twice. Put all your conditions in one filter. To drop spans, use a [`sampler`](#sampling).

* **Processors run just before the SDK's own export and don't replace it.** The session and global attributes are already set. A processor can change a log record in `onEmit`, and a span in `onStart` or, to see attributes added later, `onEnding` (experimental). A processor that throws loses the log record or span it was given, error reports included.
* **Your own exporter may miss a fatal error on Android and iOS**, because the app closes before it has sent it. The SDK's own export [stores it first](../instrumentations/errors.md).
* **A view can also drop a metric**, with `AggregationType.DROP`.
* **`logRecordProcessors` need a `logs` url, and `views` a `metrics` url.** Without one they do nothing.
* **Exponential histograms from JS are exported on web only.** On Android and iOS, a JS metric whose view asks for one is lost.

### In native code

`RNOtel.start` has the same options. They take the types of [opentelemetry-java](https://opentelemetry.io/docs/languages/java/sdk/) and [opentelemetry-swift](https://github.com/open-telemetry/opentelemetry-swift), and cover what you record with `RNOtel.tracer`, `logger` and `meter`, requests made by native code, and what the [instrumentations](../instrumentations/README.md) you list in `RNOtel.start` record, such as native crashes and app freezes.

```kt
import io.opentelemetry.contrib.filter.FilteringLogRecordProcessor
import io.opentelemetry.sdk.metrics.InstrumentSelector
import io.opentelemetry.sdk.metrics.View

RNOtel.start(this) {
    spanProcessors = listOf(MySpanProcessor())
    logRecordProcessors = { sdkProcessor ->
        listOf(
            FilteringLogRecordProcessor(sdkProcessor) { it.eventName != "cart.debug" },
        )
    }
    views = listOf(
        InstrumentSelector.builder()
            .setName("cart.adds")
            .build() to
            View.builder()
                .setAttributeFilter(setOf("app.screen.name"))
                .build(),
    )
}
```

```swift
import OpenTelemetrySdk
import ReactNativeOpenTelemetryCore

RNOtel.start { c in
  c.spanProcessors = [MySpanProcessor()]
  c.logRecordProcessors = { sdkProcessor in
    [
      FilteringLogRecordProcessor(sdkProcessor) { $0.eventName != "cart.debug" }
    ]
  }
  c.views = [
    (
      InstrumentSelector.builder()
        .setInstrument(name: "^cart\\.adds$")
        .build(),
      View.builder()
        .addAttributeFilter { $0 == "app.screen.name" }
        .build()
    ),
    (
      InstrumentSelector.builder()
        .setInstrument(name: "^(?!cart\\.adds$)")
        .build(),
      View.builder().build()
    ),
  ]
}
```

`logRecordProcessors` is always a function here. As in JS, it gets the SDK's own exporting processor and returns the whole list, so without `sdkProcessor` in it no native log, crash or freeze is exported.

* **To change a log record**, call `setAttribute` on it in Kotlin, in a processor listed before `sdkProcessor`. In Swift each processor gets its own copy, so wrap `sdkProcessor` and pass the changed record on to it.
* **[Native crashes](../instrumentations/crashes.md) pass through your log record processors on the next launch**, before they are sent, and so do [app freezes](../instrumentations/app-freezes.md) on Android. A crash you drop is never sent, and the SDK then deletes its copy. Until that launch the copy stays in the app's private storage. Android keeps its own record of C and C++ crashes and freezes.
* **Your processors run on the thread that records**, often the main thread, so keep them fast. They must not fail: an exception in Kotlin reaches the code that records, and a trap in Swift, such as unwrapping `nil`, closes the app. Crashes don't carry the global attributes, so don't expect those. In Kotlin, a stored crash that a processor fails on is lost. In Swift, a trap on a stored crash closes the app on every launch, so test your processors with a crash.
* **In Kotlin, `FilteringLogRecordProcessor` doesn't pass on `forceFlush` and `shutdown`.** The SDK flushes its own processor anyway. To send logs to an exporter of your own, filter inside your processor instead, or its queued logs are lost when the app closes.
* **In Kotlin, two views that match the same metric** export it twice, once for each view. In Swift, match each metric with only one view, or its values can be doubled.
* **In Swift, once you set `views`, only metrics that match one are exported.** The last view in the example keeps all the others: its name pattern matches everything except `cart.adds`. A Swift view can't rename a counter.
* **In Swift, `setInstrument(name:)` is a regular expression** that matches any part of the name: write `^cart\\.adds$` for one metric.
* **A view for an instrument type changes the default aggregation**, such as the buckets of every histogram: `setType(InstrumentType.HISTOGRAM)` in Kotlin, `setInstrument(type: .histogram)` in Swift. In Swift, also add a plain view for each other type you use, such as `.counter`.
* **Exponential histograms** work in Kotlin. opentelemetry-swift offers no view for them.

## Limits

A span keeps 128 attributes, 128 events and 128 links, and each event and link 128 attributes. A log keeps 128 attributes. What is over the limit is dropped, and the span or log is exported with the number of dropped items. On iOS, opentelemetry-swift leaves that number out for the attributes of an event, a link or a log. Change the limits with `spanLimits` and `logRecordLimits`, OpenTelemetry's own [span limits](https://opentelemetry.io/docs/specs/otel/trace/sdk/#span-limits) and [log record limits](https://opentelemetry.io/docs/specs/otel/logs/sdk/#logrecord-limits):

```ts
startReactNativeSdk({
  spanLimits: {
    attributeCountLimit: 256,
    attributeValueLengthLimit: 4096,
  },
  logRecordLimits: {
    attributeValueLengthLimit: 4096,
  },
});
```

```kt
import io.opentelemetry.sdk.logs.LogLimits
import io.opentelemetry.sdk.trace.SpanLimits

RNOtel.start(this) {
    spanLimits = SpanLimits.builder()
        .setMaxNumberOfAttributes(256)
        .setMaxAttributeValueLength(4096)
        .build()
    logRecordLimits = LogLimits.builder()
        .setMaxAttributeValueLength(4096)
        .build()
}
```

```swift
import OpenTelemetrySdk

RNOtel.start { c in
  c.spanLimits = SpanLimits()
    .settingAttributeCountLimit(256)
    .settingAttributeValueLengthLimit(4096)
  c.logRecordLimits = LogLimits(maxAttributeLength: 4096)
}
```

Set both to cover both. A short value length also cuts the stack trace of an error or crash.

The value length has no limit by default. `session.id` and the [global attributes](sessions.md#users-and-other-global-attributes) count towards the limits, and a log that is over its limit loses them first.
