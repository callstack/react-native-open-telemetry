# React Native OpenTelemetry SDK — v0 design

Status: implemented in v0. Author: Adam Horodyski (with Claude).

---

## 1. Intent

Build a universal OpenTelemetry distribution for React Native (bare and Expo, iOS and
Android) with a web story through the same API. It should:

- plug into any RN project with minimal setup,
- be fast (heavy work — encoding, batching, network, persistence — happens natively),
- reuse OpenTelemetry org building blocks wherever they exist,
- produce traces whose parent/child structure is a faithful cause-and-effect record of
  what happened in the app,
- be OTLP compliant, so any compliant backend (Grafana, Honeycomb, Jaeger, …) can read it.

React-idiomatic APIs and auto-instrumentations are the long-term UX goal, but **not v0**.

### v0 goal

A vertical slice: everything essential to set the SDK up and get telemetry, **with correct
nesting**, to a collector — on iOS, Android and web.

## 2. Goals, non-goals, anti-goals

**Goals (v0)**
- SDK init on Android and iOS (native-first, with a JS fallback); JS attaches to it.
- JS spans created with the stock OTel JS SDK, exported through the native pipeline.
- Correct nesting: children nest under their causal parent through `await`, promise and
  timer flows; concurrent work never leaks into another trace.
- Parenting across the JS↔native boundary in both directions.
- Web: same JS call, upstream browser SDK, direct export.
- An AI-native verification pipeline (section 9).

**Non-goals (v0)** — see the v1 backlog (section 10).
- Auto-instrumentations (press, network, navigation, lifecycle, render, long tasks).
- React-specific APIs (hooks, providers, `trace()` helpers, `'use trace'`).
- Sessions, sampling config, disk buffering, runtime header updates, enable/consent switch.
- Cross-platform data-shaping processors (`attributes`, `filter`, `redaction`).
- Logs, except errors (§4.3). Metrics are designed in §4.6 (proposed, built after v0). Old architecture (New Architecture only).

**Anti-goals** (would make this a failure even if it technically works)
- A span attached to the **wrong parent** through `await`, promise or timer flows. Losing a
  parent (span becomes a root) is acceptable degradation. Shared queues and intervals are
  handled by the documented policy in section 6.2, not left to chance.
- Vendor-specific attribute names where a semantic convention exists; anything in the
  reserved `otel.*` namespace.
- Leaking vendor SDK types (otel-java, otel-swift) into the JS↔native seam or into
  client-facing APIs — it would block swapping native implementations later (e.g. to C++).
- Forking or reimplementing an OTel building block that already exists upstream.

## 3. Constraints and context

- RN New Architecture, Hermes. Research was done against RN 0.84–0.88 / Hermes V1.
  Minimum supported RN version: **0.88**, the version every PR tests. No older
  React Native is tested.
- Upstream versions at time of writing: `@opentelemetry/api` 1.10, OTel JS stable 3.1.x /
  experimental 0.301.x (`@opentelemetry/sdk-trace` replaced `sdk-trace-base`/`-web` in 3.0),
  `@opentelemetry/browser-sdk` (lives in `open-telemetry/opentelemetry-browser`, pre-1.0),
  otel-java (stable), opentelemetry-swift 3.0.
- Nitro Modules 0.37.x (pre-1.0). Requires Xcode ≥ 27.0 (the opentelemetry-swift dependencies need Swift 6.4), NDK ≥ 27. Pin the supported range
  and document it; `react-native-nitro-modules` is a peer dependency the app installs.
- Bare RN and Expo must both work. Expo config plugins only run in `expo prebuild`, so
  nothing essential may depend on a plugin.
- opentelemetry-swift is distributed via SwiftPM only; the core pod pulls it via
  `spm_dependency`.

## 4. Architecture

Code sketches in this document are **illustrative**: they show intent and shape, not exact
signatures. Diagrams are Mermaid.

```mermaid
flowchart TB
  app["App code<br/>@opentelemetry/api + stock sdk-trace primitives"]

  subgraph mobile["Mobile (iOS / Android)"]
    direction TB
    jsm["JS: stock sdk-trace TracerProvider<br/>+ our ContextManager (runtime patch)<br/>+ our hand-off SpanProcessor"]
    nitro["Nitro adapters (thin, JSI)"]
    core["Pure Kotlin / Swift core<br/>(no RN / Nitro imports)"]
    vendor["otel-java | opentelemetry-swift<br/>batching + OTLP/HTTP exporter"]
    nspans["Native spans<br/>(created natively, parent passed explicitly)"]
    jsm -- "handOff(spans) · initialize() · flush()" --> nitro --> core --> vendor
    nspans --> vendor
  end

  subgraph web["Web"]
    direction TB
    jsw["JS: sdk-trace TracerProvider (7)<br/>+ same ContextManager"]
    wexp["OTLP/HTTP proto fetch exporter (upstream)"]
    jsw --> wexp
  end

  app --> jsm
  app --> jsw
  vendor --> col[("OTLP collector")]
  wexp --> col
```

| Ours vs upstream | |
|---|---|
| upstream, reused as-is | `@opentelemetry/api`, `sdk-trace`, otel-java, opentelemetry-swift, exporters |
| ours | ContextManager patch, hand-off processor, Nitro adapters, pure native core, Metro helper |

### 4.1 Where spans live
- **JS spans live in the stock JS SDK** (`@opentelemetry/sdk-trace` `TracerProvider`) on both
  mobile and web, so all upstream JS primitives work unchanged: `SpanProcessor`, `Sampler`,
  `InMemorySpanExporter`, `registerInstrumentations`.
- **Native spans live in the native SDK** and never pass through JS.
- Parent/child relationships across sides are carried purely by IDs (`traceId`,
  `parentSpanId`); the backend rebuilds the tree regardless of which side exported a span.
- **Hand-off entry point:** JS spans enter native at the
  **batching/export stage**, as native `SpanData` (Java: implement the `SpanData`
  interface; Swift: construct the `SpanData` struct), enqueued into the native batch
  processor / exporter. They are **not** faked as live native spans (otel-java's
  `SpanWrapper` is package-private; Swift's `ReadableSpan` extends the full `Span`
  protocol). Consequence: custom native `SpanProcessor`s do not see JS spans; JS spans are
  processed by JS processors. Anything that must apply to all spans (v1 data-shaping specs)
  is implemented as a native exporter wrapper, which does see both. The repo's history
  (commit `fe4d4b8`, removed `exportTraces`) has an earlier Kotlin version of the conversion.
- **Hand-off cadence:** one
  **synchronous void** Nitro call per ended span from our JS `SpanProcessor.onEnd`, but the
  seam is **batch-shaped**: `handOff(spans: SeamSpan[])`, called with one span in v0. If
  measurement later says to batch (e.g. microtask coalescing), that is a JS-only change: no
  seam change, codegen or fixture rewrite. On the JS thread native only copies the struct
  and enqueues; parsing IDs, building attributes (int/double rule) and `SpanData` happen on
  the native export thread. JS keeps no buffer, so a JS reload or crash doesn't lose ended
  spans.
- Considered and rejected: native owns all spans with a JS proxy (Embrace's model). It
  loses JS `SpanProcessor`s on mobile, adds a JSI call per span operation, and risks leaked
  unended native spans.

Life of a JS span on mobile:

```mermaid
sequenceDiagram
  autonumber
  participant App as App code (JS)
  participant SDK as sdk-trace (JS)
  participant HP as Hand-off processor (JS, ours)
  participant N as Nitro adapter
  participant Core as Kotlin/Swift core
  participant V as otel-java / otel-swift
  participant C as Collector
  App->>SDK: tracer.startSpan('work')
  Note over SDK: plain JS object; JS processors' onStart run here
  App->>SDK: span.setAttribute(...) / span.end()
  SDK->>HP: onEnd(ReadableSpan)
  HP->>N: handOff([spanStruct])  [sync, void]
  N->>Core: convert (no RN types past here)
  Core->>V: enqueue SpanData into native batch processor
  Note over V: background thread
  V->>C: OTLP/HTTP (protobuf), retries
```

The hand-off processor, roughly:

```ts
// illustrative
class NativeHandOffProcessor implements SpanProcessor {
  onStart() {}
  onEnd(span: ReadableSpan) {
    if (!(span.spanContext().traceFlags & TraceFlags.SAMPLED)) return;
    native.handOff([toSeamStruct(span)]); // HrTime, typed attributes, scope, parent
  }
  forceFlush() { return native.flush(); }
  shutdown() { return native.flush(); }
}
```

### 4.2 Native core and the seam
- A native core per platform holds all native logic (span hand-off → `SpanData`, SDK
  setup, export config, the native parenting helper); the Nitro HybridObject is a thin
  adapter over it.
  - Android: the core (`android/src/main/java/com/callstack/otel/core`) reads Nitro's
    generated seam structs directly; no hand-kept copy of the seam types. Core depends on
    `opentelemetry-sdk` and the OTLP exporter.
  - iOS: the core (`ios/Core/*.swift`) takes opentelemetry-swift types only. Nitro's
    generated Swift structs are typealiases of C++ structs, so code using them needs C++
    interop, and the core must not (below): the Nitro adapter pod builds `SpanData` from
    the seam structs and hands the core `ReadableSpan`s. *(The app's non-interop Swift `AppDelegate` cannot import a Nitro C++-interop module, so iOS ships
    two pods: pure-Swift `ReactNativeOpenTelemetryCore` (`ios/Core` + `RNOtel`) and the Nitro adapter pod that
    depends on it. Autolinking links one podspec per package, so apps add `pod 'ReactNativeOpenTelemetryCore',
    :path => '../node_modules/react-native-open-telemetry'` to their Podfile.)*
- **v0 uses otel-java directly, not opentelemetry-android**: otel-java is
  stable; opentelemetry-android is alpha, adds desugaring/AGP constraints, and v0 needs none
  of its instrumentation. Add it with v1 lifecycle work. Watch OkHttp version alignment
  with RN's own OkHttp.
- The **Nitro spec uses only OTel-neutral shapes**: `SpanContext`
  `{traceId, spanId, traceFlags, traceState}`, span kind, status, typed attribute values,
  times, events, links, instrumentation scope (name, version, `schemaUrl`). No Java/Swift types.
- Kotlin/Swift is the starting implementation; parts may move to C++ later
  (opentelemetry-cpp was evaluated: stable, but heavy for mobile — libcurl + protobuf +
  abseil — and has no mobile instrumentation). The seam rule keeps that move invisible.
- Nitro is kept for Swift/Kotlin without an ObjC++ shim, typed attribute
  value variants, and zero-copy `ArrayBuffer`. Keep the v0 spec **callback-free**: no
  native→JS callbacks or event emitters.

### 4.3 The seam in detail (v0)
A sketch of the Nitro spec:

```ts
// illustrative: src/specs/Otel.nitro.ts
type HrTime = number[]; // [seconds, nanos]; Nitro/Swift rejects tuples (swiftlang/swift#75865)
interface SeamSpanContext { traceId: string; spanId: string; traceFlags: number; traceState?: string }
type AttrValue = string | number | boolean | string[] | number[] | boolean[];
interface SeamAttribute { key: string; value: AttrValue }
interface SeamSpan {
  context: SeamSpanContext; parentSpanId?: string; name: string; kind: number;
  start: HrTime; end: HrTime; attributes: SeamAttribute[];
  events: { name: string; time: HrTime; attributes: SeamAttribute[] }[]; // named interfaces (SeamEvent, SeamLink, SeamStatus, SeamScope) in code: Nitro rejects anonymous objects
  links: { context: SeamSpanContext; attributes: SeamAttribute[] }[];
  status: { code: number; message?: string };
  scope: { name: string; version?: string; schemaUrl?: string; attributes: SeamAttribute[] };
}
interface Otel extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  initialize(config?: SeamConfig): { alreadyInitialized: boolean; testMode: boolean; error?: string }; // idempotent
  handOff(spans: SeamSpan[]): void;              // sync, one span per ended span in v0
  handOffLogs(logs: SeamLog[]): void;            // sync, one record per call
  flushSync(timeoutMs: number): void;            // blocks; only before a fatal error closes the app
  flush(timeoutMs: number): Promise<void>;
}
```

No `io.opentelemetry.*` or OpenTelemetrySdk types appear here; every field maps 1:1 to the
OTel data model.
- `initialize(config?)` — sync, idempotent. Returns `alreadyInitialized: true` when native
  init already ran (config ignored), and `error` when init failed (e.g. an invalid URL) or
  when native isn't initialized and no config was given. It replaces the earlier
  `getResource()`: JS never needs native's resource, because JS spans are exported with it.
- `handOff(spans)` — sync void (4.1).
- **Errors are log records, not span events** (semconv: exceptions in logs are stable, on spans deprecated). JS uses the
  stock `sdk-logs`; `handOffLogs` passes each record to the native logger and OTLP log exporter. Trace and session
  sampling don't apply to them. A fatal error is flushed with `flushSync` before the previous handler runs, because
  the process dies right after it; what is not sent by then is on disk.
- **Telemetry goes to disk first, then to the server** (`diskBuffering`, #52), in the export step of both batch processors. A
  batch is deleted after the server's answer, so a kill in between sends it twice: a duplicate is better than a loss. Network
  errors and the statuses OTLP calls retryable (429, 502, 503, 504) keep it; any other status drops only that batch.
  A batch that cannot be stored is sent directly. With the option off, `initialize` deletes the buffers of earlier launches, also when the export config is invalid, and sends nothing:
  whoever turned storage off, for example for lack of consent, gets neither a stored copy nor a late export. Only `spans` and `logs`
  are deleted, because opentelemetry-android stores next to them, in `opentelemetry/signals`.
  - **Android:** `opentelemetry-disk-buffering` stores, and we send (upstream has no sender). Every batch gets its own storage
    instance, closed at once: an open file cannot be read until its 30 s write window ends. Its files are named by
    millisecond, so the writer waits 1 ms. Opening a storage promotes temporary files, so opening and writing share a lock.
    It evicts once the folder plus one file of the maximum size is over its limit, so that limit is 14 MB to evict above 10 MB.
  - **iOS:** opentelemetry-swift's `PersistenceExporter` stores and sends. Its default preset loses data: a batch over 256 KB
    is dropped, and a file still being appended to can be sent and deleted. Hence one file per batch and 4 MB. It stores JSON, which
    has no NaN or Infinity: a span with one is sent directly. It ignores flush timeouts, so the core waits with its own.
    It reports success when a write fails (`FileWriter` has an empty `catch`), so the core checks that the file is there and
    complete. `OtlpClient` replaces `BaseHTTPClient`, whose error hides the status; with it, one batch answered 400 blocked every later one.
  - **Not on web:** no upstream exporter stores telemetry, and an uncaught error does not close the page.
- **Native crashes are `app.crash` log records, sent on the next launch** (iOS, #69). `app.crash` is the semantic convention and
  what opentelemetry-android sends; Android (#68) takes the same shape.
  - **Upstream does the work:** opentelemetry-swift's `Crash` module (KSCrash) catches, stores and formats. The core renames its
    `device.crash`, sets the severity and passes the record to the log pipeline, which has it on disk before KSCrash deletes the report.
  - **The global logger provider:** the module logs only through opentelemetry-swift's global one, so the core registers one that takes
    crashes and drops the rest. It replaces a provider the app registered before. Native logs (#60) can build on it.
  - **Its defaults don't fit.** They report a killed app as a crash, hence four monitors instead of all. They cut the report at 25 KB,
    which drops the image UUIDs a backend needs to symbolicate, hence compact images (282 KB became 9 KB) and 100 KB.
  - **Resource:** upstream uses the resource of the launch that reports. The convention wants the one that crashed, so each launch
    adds its start time and resource to `opentelemetry/crashes/launches.json`, and a crash takes the last one that started before it.
    One stored resource is not enough: an app that crashes at every start has several launches' reports waiting.
  - **Session:** upstream hands KSCrash the session later, on a background queue. The core sets it in the config, so a crash right after
    `start` has one too. Without it upstream also gives the crash the time of the next launch.
  - **Fatal JS errors:** React Native raises an `NSException` for them, and while it closes the app another thread sometimes segfaults first.
    So once JS has reported a fatal error, through `flushSync`, nothing writes a crash report until JS starts again (an app can recover by
    reloading). An error raised before the JS SDK started is still reported as a crash.
  - **`diskBuffering` off** means no crash reports, and deletes stored ones: a crash can only be sent if it was stored.
  - **The package trait:** `Crash` is behind the trait `CrashReporting`. CocoaPods cannot write traits yet, so the core podspec adds
    them to the Pods project. Drop that once [fastlane/Xcodeproj#1049](https://github.com/fastlane/Xcodeproj/pull/1049) is released.
  - **`@_implementationOnly import`:** with a plain import, the adapter pod and the app would need KSCrash's module maps to compile.
  - **PLCrashReporter rejected:** with it 1 or 2 of 8 crashes were lost next to Sentry or Crashlytics (KSCrash: none), it has no message
    for Swift traps and C++ exceptions, and had no commit in 2026. It is smaller: 80 KB of download against 333 KB.
- `flush()` — Promise; flushes JS processors, then native export, with a timeout. Must never
  block the main thread; must resolve safely after a JS runtime reload.
- **Background flush:** native flushes when the app goes to background, without blocking:
  asynchronously on Android (`ProcessLifecycleOwner` `ON_STOP`, never `join()` on the main
  thread), inside `beginBackgroundTask`/`endBackgroundTask` on iOS so the request isn't
  suspended mid-flight.
- **Times** cross the seam as OTel's `HrTime` shape, `[seconds, nanos]` (two numbers),
  because epoch nanoseconds (~1.7e18) exceed what a JS number holds exactly. Known floor:
  Swift `SpanData` stores times as `Date` (≈ sub-µs quantization); document it.
- **Attribute typing:** JS can't tell `1` from `1.0`. Follow the OTLP JS transformer's rule
  (`Number.isInteger` → int) on the native side too, so platforms agree. Values outside
  `AttrValue` (null, nested objects, bytes, mixed or null-containing arrays) are dropped at the
  seam in v0.
- **Cross-boundary parenting:**
  - **JS → native**: native work started on behalf of JS takes a `SpanContext` (or a
    `traceparent` string) and starts its span with an **explicit parent**
    (`spanBuilder.setParent(...)`), `isRemote = false`. Never rely on native thread-local
    "current context". v0 ships a small public native helper (Kotlin + Swift) so app native
    code can do this, plus a test-only HybridObject in the example app that exercises it.
  - **Native → JS**: native returns the `SpanContext` of a native span; JS wraps it as a
    non-recording parent (`trace.wrapSpanContext`) and starts children under it.

  ```mermaid
  sequenceDiagram
    participant JS as JS (inside span A)
    participant AppNative as App's native module
    participant Helper as Our native helper
    participant V as Native SDK
    JS->>AppNative: doWork(traceparent of A)
    AppNative->>Helper: contextFrom(traceparent)
    Helper->>V: spanBuilder("native.work").setParent(A, isRemote=false)
    V-->>AppNative: span B (child of A)
    AppNative-->>JS: result + SpanContext of B
    Note over JS: trace.wrapSpanContext(B) → children of B in JS
  ```

  ```kotlin
  // illustrative: app native code using our helper
  fun doWork(traceparent: String): String {
    val span = RNOtel.tracer("com.acme.native").spanBuilder("native.work")
      .setParent(RNOtel.contextFrom(traceparent))   // explicit parent, never thread-local
      .startSpan()
    try { /* work */ } finally { span.end() }
    return RNOtel.traceparentOf(span)               // hand B back to JS
  }
  ```

  ```ts
  // illustrative: JS side
  const childCtx = await tracer.startActiveSpan('A', async (a) => {
    const tp = native.doWork(toTraceparent(a.spanContext()));
    return trace.setSpan(context.active(), trace.wrapSpanContext(fromTraceparent(tp)));
  });
  context.with(childCtx, () => tracer.startSpan('js.after_native').end()); // child of B
  ```
- **Sampling:** the stock parent-based sampler on both sides, sampling everything by default; both
  honor the `traceFlags` passed across, so a non-sampled parent never yields shipped
  children on the other side. A root span is kept when its session is (`session.sampleRatio`,
  drawn once per session) and the stock trace ratio sampler keeps it (`traceRatio`). Native
  decides both: `getSession()` returns `sampled`, `initialize` returns `traceRatio`.
  The stock ratio samplers in JS, Java and Swift disagree on about half of trace IDs at 0.5,
  so only parent-based sampling keeps a cross-boundary trace whole.
- **Resource identity:** one resource, owned by native. JS spans exported by
  native carry it; JS does not add its own `telemetry.sdk.*` values. Our SDK identifies
  itself with the semantic-convention distro attributes `telemetry.distro.name` /
  `telemetry.distro.version` (`telemetry.sdk.*` stays otel-java / opentelemetry-swift's).
  Carry `schemaUrl` for resource and scope.
- **Clock:** both
  sides use wall-clock epoch time. JS keeps upstream `sdk-trace` timing: each span starts at
  `Date.now()` and measures its duration with `performance.now()`; there is no extra JS offset
  (sdk-trace 3.1 has no time-source hook). Error between JS and native siblings is under 1 ms;
  scenarios use explicit timestamps, so test output is unaffected.
- **Before native is ready / failures:** no pre-init buffer. `initialize`
  runs synchronously inside `startReactNativeSdk` before the JS provider is registered, so
  no span can end before native is ready; spans started earlier come from the API's no-op
  provider. Native init failure, or a missing native module (Expo Go), is reported once,
  loudly (`console.error`), and `startReactNativeSdk` returns a working no-op handle. The
  SDK never throws into the app.
- **Multiple runtimes:** one native singleton; `initialize` is safe under
  concurrent calls; each JS runtime has its own hand-off. Per-runtime
  attributes are out of scope for v0.

### 4.4 Configuration
- **Mobile, preferred**: config lives in **one native init call** in
  `MainApplication.onCreate` / `AppDelegate` (endpoint, static headers, service
  name/version, resource attributes). Native starts before JS (needed later for app start
  and early crashes). Guard Android init to the main process.
- **Mobile, fallback**: `startReactNativeSdk(config)` initializes native itself
  when no native init happened (Sentry does the same). This is the path for Expo managed
  apps without a config plugin; it loses only pre-JS capture. Prior art: §12 P7.
- When native init did happen, `startReactNativeSdk({...})` attaches; JS export config is
  ignored with one warning.
- Returns `{ tracerProvider, meterProvider, forceFlush(), shutdown() }`, the names OTel JS
  uses on every provider and SDK. On mobile `shutdown` stops only the JS provider, never the
  native singleton. The returned providers are the ones registered globally. `forceFlush`
  flushes both signals (on mobile the JS meter provider, which hands its metrics to native,
  then native `flush` for spans and all metrics). *(`meterProvider`: proposed with metrics,
  §4.6.)*
- Missing or invalid config logs one error and returns a no-op handle (as browser-sdk does
  with `invalidConfig`); it never throws.
- **Endpoints, one URL per signal (proposed with metrics, §4.6; replaces v0's single
  `exportConfig.url`).** `exportConfig.traces.url` and `exportConfig.metrics.url` (natively
  `export.traces.url` / `export.metrics.url`) are the OTLP/HTTP endpoints of their signal
  (e.g. `https://collector:4318/v1/traces`, `…/v1/metrics`), used as given on every platform.
  No path is appended; v0's rule, and what all three upstream HTTP exporters do with an
  explicit URL (otel-java `setEndpoint` "include the full HTTP path"; JS `url`;
  opentelemetry-swift `endpoint: URL`).
  - **A signal is on when its URL is set.** Neither set is the existing "missing config"
    case: one error, no-op handle. Traces only, metrics only and both are all valid.
  - **Headers:** `exportConfig.headers` go to every signal; `traces.headers` /
    `metrics.headers` are merged over them, the signal's value winning on the same key. The
    same precedence as OTel's `OTEL_EXPORTER_OTLP_HEADERS` vs
    `OTEL_EXPORTER_OTLP_<SIGNAL>_HEADERS`. Why per signal at all: some backends need a header
    on one signal only (e.g. a metrics dataset header); one shared map covers the common
    case.
  - **Metrics are cumulative.** No temporality option yet (§4.6.4).
  - v0 is unreleased, so the old `exportConfig.url` is replaced, not aliased.
- **Web**: the same call takes exporter options, mirroring `startBrowserSdk`'s option names
  (`serviceName`, `serviceVersion`, `resourceAttributes`,
  `exportConfig: { headers, traces: { url, headers }, metrics: { url, headers } }`,
  `instrumentations`, …).
- **`instrumentations`** takes the `Instrumentation` interface of `@opentelemetry/browser-api`, on every platform. The SDK calls
  `enable({tracerProvider, loggerProvider})`, and `disable()` on shutdown, as `startBrowserSdk` does. Ours extend its
  `InstrumentationBase`. `@opentelemetry/instrumentation` was not used: it is the Node contract and brings module-loading hooks.
- **Network URL lists:** `ignoreUrls` and `propagateTraceHeaderCorsUrls`, same names in JS, Kotlin and Swift. Strings that
  match the whole URL, with `*` for any characters: JS, Java and Swift regexes differ. Native resolves them and
  `initialize` returns them to JS. Unset, `traceparent` goes to every URL on mobile and to the own origin on web.
- **Disk buffering** is on by default and has one option, `enabled`, named as in opentelemetry-android's DSL. The limits
  (10 MB per signal, 18 h) are fixed until someone needs others.
- **Native requests on iOS are traced automatically** by upstream's `URLSessionInstrumentation`, which swizzles `URLSession`.
  Requests React Native and Expo make are skipped by a `URLProtocol` property, which is never sent: JS labels every
  `XMLHttpRequest` with `setTrackingName`, and `expo/fetch` sets its own. `<Image>` loads are skipped too, as on Android.
- **Native requests on Android are opt-in per client** (`RNOtel.callFactory(client)` over upstream's `createCallFactory`).
  The clients React Native and Expo own are never traced, so a JS request cannot get a second span: natively an
  `expo/fetch` request looks like any other, so skipping JS requests would need a marker header.
- Option names mirror upstream (`startBrowserSdk`, declarative config schema) wherever
  upstream has a name. Rejected: OTel declarative config YAML (not supported by
  opentelemetry-swift or opentelemetry-android); a build-time baked config file (sugar).
- Native init is our own thin API wrapping the vendor SDKs; clients never call vendor
  builders directly. iOS and Android each declare config in their own language; accepted.

Usage, roughly (names are placeholders):

```kotlin
// android: MainApplication.onCreate — preferred, native-first
RNOtel.start(this) {
  serviceName = "shop"; serviceVersion = BuildConfig.VERSION_NAME
  export {
    headers = mapOf("x-api-key" to KEY)
    traces { url = "https://collector.example.com:4318/v1/traces" }
    metrics { url = "https://collector.example.com:4318/v1/metrics" }
  }
  resourceAttributes = mapOf("deployment.environment.name" to "prod")
}
```

```swift
// ios: AppDelegate — preferred, native-first
RNOtel.start { c in
  c.serviceName = "shop"; c.serviceVersion = Bundle.main.version
  c.export = .init(headers: ["x-api-key": KEY],
                   traces: .init(url: "https://collector.example.com:4318/v1/traces"),
                   metrics: .init(url: "https://collector.example.com:4318/v1/metrics"))
}
```

```ts
// index.js (mobile + web). With native init: attaches. Without (Expo managed): initializes.
import { startReactNativeSdk } from 'react-native-open-telemetry';
startReactNativeSdk({
  // only needed on web, or as the mobile fallback when no native init ran:
  serviceName: 'shop',
  exportConfig: {
    headers: { 'x-api-key': KEY },
    traces: { url: 'https://collector.example.com:4318/v1/traces' },
    metrics: { url: 'https://collector.example.com:4318/v1/metrics' },
  },
  spanProcessors: [/* stock sdk-trace SpanProcessors, unchanged */],
});
```

The seam config follows the same shape: `SeamConfig` loses `exportUrl`/`exportHeaders` and
gains `traces?: SeamSignal`, `metrics?: SeamSignal` with
`SeamSignal { url: string; headers: SeamAttribute[] }` (Nitro needs named interfaces, 4.3).
Headers are merged where the config is written: the JS config, or the native `RNOtelConfig`. The seam and the cores get
merged headers per signal.

```js
// metro.config.js: installs the context patch before any app module
const { withOtel } = require('react-native-open-telemetry/metro');
module.exports = withOtel(getDefaultConfig(__dirname));
```

### 4.5 Naming
1. Semantic conventions first, with `schemaUrl` set on tracers. Runtime code imports only
   the stable `@opentelemetry/semantic-conventions` entry; incubating keys are inlined as
   constants (Metro doesn't tree-shake, so `/incubating` would ship every key).
2. Instrumentation scope (tracer name + version) identifies which component produced a span.
3. Only concepts with no convention get custom names, prefixed `com.callstack.*`
   (OTel naming guidance: reverse-domain prefix; `otel.*` is reserved).

Package name: `react-native-open-telemetry` (subpath `/metro`). Entry function:
`startReactNativeSdk`, on web too.

### 4.6 Metrics (proposed, built after v0)

Status: design only, nothing implemented. The published 0.2 had metrics (JS `sdk-metrics`
over OTLP/HTTP JSON; a separate otel-java `SdkMeterProvider` over gRPC on Android; nothing
on iOS). v0 removed them. This section brings them back **the way spans work: JS aggregates,
native exports**. Upstream versions checked: otel-java 1.68.0, opentelemetry-swift 2.6.0
(core + exporters), `@opentelemetry/sdk-metrics` 3.1.1 with
`@opentelemetry/exporter-metrics-otlp-proto` 0.301.2 (web only), spec at `4e01937`.

Metrics are best effort next to spans (JS background flush, reloads: 4.6.4, 4.6.6). Spans and traces stay the priority.

#### 4.6.1 Model: JS aggregates, native exports
- **JS metrics are aggregated by the stock JS SDK.** `startReactNativeSdk` builds
  `MeterProvider` + `PeriodicExportingMetricReader`. On mobile the reader's exporter is ours,
  `HandOffMetricExporter`: it maps `ResourceMetrics` to seam structs and calls
  `exportMetrics` once per export (4.6.3). On web it is the stock `OTLPMetricExporter`.
- **Native metrics are aggregated by the native SDK.** The native core builds
  `SdkMeterProvider` (otel-java) / `MeterProviderSdk` (opentelemetry-swift) +
  `PeriodicMetricReader` next to the tracer provider. App native code gets meters from
  `RNOtel.meter`.
- **Native exports both.** One `OtlpHttpMetricExporter` per core, with native's resource, URL
  and merged headers, serves the native reader and the JS hand-off. Exactly as for spans, JS
  never holds the resource, the URL or the headers.
- **One config, read only by native** (4.4). JS needs no metrics setting: there is no
  temporality option (4.6.4), so `SeamInitResult` is unchanged.
- **No shared instruments.** A JS instrument and a native instrument are never the same
  instrument. To increment a native metric from JS, the app calls its own native module,
  which records on its `RNOtel.meter` instrument (the same pattern as `doWork` in 4.3).
- **No idle traffic.** All three readers skip the export when there is nothing to send:
  otel-java `PeriodicMetricReader` (`metricData.isEmpty()`, line 290), opentelemetry-swift
  `PeriodicMetricReaderSdk` (`metricData.isEmpty`, line 91), JS
  `PeriodicExportingMetricReader` (`scopeMetrics.length === 0`, line 197). An app that
  records nothing in JS makes no `exportMetrics` call; one that records nothing natively
  sends no native batch.
- **Two requests, not one.** JS and native batches export separately. otel-java could merge
  them (`SdkMeterProviderBuilder.registerMetricProducer`), but opentelemetry-swift 2.6 has no
  public way to add a producer, so both platforms keep two requests.

```mermaid
flowchart LR
  subgraph mobile["Mobile"]
    jsapp["JS: metrics.getMeter(...)"] --> jsmp["sdk-metrics MeterProvider<br/>PeriodicExportingMetricReader"] --> hand["HandOffMetricExporter"]
    hand -- "exportMetrics(SeamMetric[])" --> conv["native core: JS points → MetricData"]
    nat["app native code: RNOtel.meter(...)"] --> nmp["native MeterProvider<br/>PeriodicMetricReader"]
    conv --> nexp["OtlpHttpMetricExporter<br/>native resource, URL, headers"]
    nmp --> nexp
  end
  subgraph web["Web"]
    jsw["JS: metrics.getMeter(...)"] --> wmp["sdk-metrics MeterProvider"] --> wexp["OTLPMetricExporter (proto)"]
  end
  nexp --> col[("collector /v1/metrics")]
  wexp --> col
```

App code, the same file on every platform:

```ts
// index.js: first line, before the app is imported (4.6.6)
startReactNativeSdk();

// src/cart.ts
const adds = metrics.getMeter('shop.cart').createCounter('cart.adds', { unit: '{item}' });
adds.add(1, { screen: 'checkout' });
```

```kotlin
// app native code
val taps = RNOtel.meter("shop.native").counterBuilder("native.taps").build()
taps.add(1)
```

#### 4.6.2 Single writer
The metrics data model (Stable): *"All metric data streams within OTLP MUST have one logical
writer"*
([data-model.md#single-writer](https://github.com/open-telemetry/opentelemetry-specification/blob/4e01937ed7d734e5f4feb8ffba89f1b6b960ab59/specification/metrics/data-model.md#single-writer)).
A stream is identified by resource, scope, metric name (+ kind, unit) and attributes. JS and
native metrics are exported under one resource, so each side must write its own scopes:
- **Rule (documented):** don't create an instrument with the same name in the same meter
  scope from JS and from native. If an app does, the backend sees two writers of one stream.
  We don't detect it.
- **Multiple JS runtimes** each build their own `MeterProvider`, so the same JS instrument in
  two runtimes is two writers. Rare; documented, as per-runtime attributes are out of scope
  (4.3).
- **A fleet** is many writers too: every install sends the same resource. 0.2 had the same
  problem. See open question 1.

#### 4.6.3 What crosses the seam
Nothing per measurement, and nothing at init. One call per JS export (every 60 s, or on
flush), the metrics counterpart of `handOff(spans)`:

```ts
// illustrative additions to Otel.nitro.ts
type SeamMetricKind = 'sum' | 'gauge' | 'histogram';
interface SeamPoint {
  start: HrTime; end: HrTime; attributes: SeamAttribute[];
  value?: number;                                         // sum, gauge
  count?: number; sum?: number; min?: number; max?: number; // histogram
  boundaries?: number[]; counts?: number[];
}
interface SeamMetric {
  scope: SeamScope; name: string; description: string; unit: string;
  kind: SeamMetricKind; isLong: boolean; isMonotonic: boolean; points: SeamPoint[];
}
interface Otel {
  // …v0 methods unchanged
  exportMetrics(metrics: SeamMetric[]): void;
}
```

- **Same contract as `handOff`:** synchronous, returns at once, never throws. The core
  converts and exports on its own worker, never on the JS thread. Before native init, after
  a failed init or without `metrics.url`, the core drops the batch.
- **`isLong`** comes from the instrument's `valueType` (`ValueType.INT`), so a JS integer
  counter exports as `asInt`, as otel-java's would.
- **Only what `sdk-metrics` produces with default aggregation** crosses: sums, gauges,
  explicit-bucket histograms. Exponential histograms need a view, and views aren't exposed
  (4.6.4); the exporter skips other types.

#### 4.6.4 JS pipeline
| Setting | Choice | Why |
|---|---|---|
| Packages | `@opentelemetry/sdk-metrics` 3.1.1 on every platform; `@opentelemetry/exporter-metrics-otlp-proto` 0.301.2 on web only (`start.web.ts`), pinned exactly | Same release train as the pinned `sdk-trace` 3.1.1 and `exporter-trace-otlp-proto` 0.301.2. Mobile bundles no JS OTLP exporter. |
| Exporter | mobile: `HandOffMetricExporter` (a `PushMetricExporter`); web: `OTLPMetricExporter` | As for spans: `NativeHandOffProcessor` on mobile, the stock exporter on web. |
| Temporality | **cumulative**, no option | The spec default, and what every reader here picks without config. `sdk-metrics` picks temporality in JS at collection time (`TemporalMetricProcessor`, from the exporter's `selectAggregationTemporality`); an option would need a value from native in `SeamInitResult`. Add it when someone asks (§10). |
| Export interval | **60 s**, not configurable yet | The JS default. Test mode: 120 s, so only `forceFlush` exports (9.6). |
| Background | mobile: an `AppState` `'background'` listener calls `meterProvider.forceFlush()` | The hand-off is one synchronous call, and the export then runs natively inside the existing background task. Still best effort: iOS can suspend the JS thread before the listener runs. |
| Views, cardinality | stock `sdk-metrics` defaults, views not exposed | Upstream. Add a views option when someone asks. |
| Global | registered with `metrics.setGlobalMeterProvider` and returned as `handle.meterProvider` | As for the tracer provider. |

- **Every JS instrument works**, including observables and `addBatchObservableCallback`:
  callbacks run in JS at collection time; nothing calls JS from native.
- **Mobile and web share the meter provider code**; only the exporter differs, as for spans.

#### 4.6.5 Native pipeline
Both cores build it next to the tracer provider when `metrics.url` is set:

| Setting | Choice | Why |
|---|---|---|
| Exporter | One `OtlpHttpMetricExporter`, URL as given, merged headers, built lazily, shared by the native reader and the JS hand-off | The same code path as the span exporter: otel-java's span and metric exporters wrap the same internal `HttpExporterBuilder` (retry on by default); Swift's wrap `OtlpHttpExporterBase` (no retry; `requeueOnFailure: true`; pending queue behind a lock, so sharing is safe). |
| Temporality | cumulative (the exporters' default) | As in 4.6.4. |
| Export interval | **60 s** | otel-java's default. Swift's `PeriodicMetricReaderBuilder` defaults to **1 s**, so iOS sets it. Test mode: 120 s. |
| Background flush | the existing hooks also call `meterProvider.forceFlush()` | Android: queued on the reader's worker, never joined on the main thread. iOS: blocks up to the export timeout, so it runs on the global queue inside the existing background task. |
| Exemplars | **off** (otel-java `ExemplarFilter.alwaysOff()`, Swift `AlwaysOffFilter()`) | Swift's default is `AlwaysOn` (an exemplar on every point). Off on both keeps them alike; JS points carry none either. v1 option in §10. |
| Cardinality, views | SDK defaults, not exposed | otel-java: 2,000 attribute sets, then an overflow series. Swift: a hard 2,000, then new sets are dropped. Documented. |

**JS points → `MetricData`**, with the SDKs' own types only:
- **Android:** `JsMetricData` implements the public `MetricData` interface, as `JsSpanData`
  implements `SpanData`. Points and data use otel-java's public factories:
  `LongPointData.create`, `DoublePointData.create`, `HistogramPointData.create`,
  `SumData.createLongSumData` / `createDoubleSumData`, `GaugeData.createLongGaugeData` /
  `createDoubleGaugeData`, `HistogramData.create`. Build one `InstrumentationScopeInfo` per
  scope: otel-java's encoder put each metric in its own `ScopeMetrics` when every metric had
  its own scope instance.
- **iOS:** `LongPointData(…)`, `DoublePointData(…)`, `HistogramPointData(…)`,
  `SumData(…)` / `GaugeData(…)` / `HistogramData(…)` and `MetricData.createLongSum(…)` etc.
  These exist in opentelemetry-swift-core 2.6.0 but are `internal` (also on `main`), unlike
  their otel-java counterparts and Swift's own public `SpanData` setters. **We ship a fork**
  of opentelemetry-swift-core 2.6.0 that changes only access levels (14 lines in 4 files):
  the six `MetricData.create*` factories, the `SumData` / `GaugeData` / `HistogramData` /
  `SummaryData` / `ExponentialHistogramData` initializers, and the `LongPointData` /
  `DoublePointData` / `HistogramPointData` initializers become `public`. The podspec's
  `spm_dependency` points at the fork's tag. (The SDK now pins opentelemetry-swift 3.0.0, which
  absorbed the core repo and still has these `internal`, so the fork is of opentelemetry-swift.) No upstream PR for now; dropping the fork later
  is a URL change.
- **Proof** (2026-11-30, the pinned versions): `sdk-metrics` with a hand-off exporter produced
  a counter, up-down counter, histogram with bucket advice, gauge and observable gauge in one
  export; both cores converted them as above and the stock `OtlpHttpMetricExporter` returned
  success; a fake collector decoded all five under the native resource with the native
  headers. Against stock 2.6.0 the iOS code doesn't compile (`'createLongSum' is
  inaccessible due to 'internal' protection level`).
- **Build check:** opentelemetry-swift depends on upstream opentelemetry-swift-core, and our
  podspec on the fork; both resolve to the package identity `opentelemetry-swift-core`.
  SwiftPM 6.4 takes the root's dependency with a warning ("will be escalated to an error in
  future versions"). Verify in the bare and Expo apps under CocoaPods before building on it.

opentelemetry-swift 2.6 has everything else this needs: all sync and observable instruments
with long and double, scope version and `schemaUrl`, bucket advice, resource, exemplar
filter, and the OTLP/HTTP protobuf exporter. Its gaps, documented and not patched: the 1 s
default interval, the cardinality drop, `AlwaysOn` exemplars, a cumulative start time taken
from `Date()` instead of the builder clock, and no `ScopeMetrics.schemaUrl` in the encoder
(the same gap as for spans, §9.1).

Native public API, next to `RNOtel.tracer`, same no-op rule:

| | Android (`com.callstack.otel.RNOtel`) | iOS (`RNOtel`) |
|---|---|---|
| Meter on the native provider (no-op before init or without `metrics.url`) | `RNOtel.meter(name, version?)` → `io.opentelemetry.api.metrics.Meter` | `RNOtel.meter(name, version:)` → `any Meter` |

Builder check: that `any Meter` (an associated-type protocol in opentelemetry-swift 2.6) is
usable from app Swift code without casts; otherwise return the concrete `MeterSdk` with a
`DefaultMeter` fallback.

#### 4.6.6 Lifecycle and failures
- **Before `startReactNativeSdk`:** `metrics.getMeter()` returns the API's no-op meter and its
  instruments stay no-op forever: `@opentelemetry/api` has no proxy meter provider (unlike
  tracing's `ProxyTracerProvider`). The same on web; upstream behavior. Documented:
  `startReactNativeSdk()` is the first line of `index.js`.
- **Native code before native init:** `RNOtel.meter` returns the no-op meter, as
  `RNOtel.tracer` does.
- **Failed init or a missing native module:** no meter provider on either side;
  `handle.meterProvider` is the API's no-op and no global is registered. Init failure is
  reported once (4.3).
- **No `metrics.url`:** on web, JS builds no meter provider. On mobile JS doesn't know, so it
  aggregates and hands off and native drops the batch, as it would for spans without an
  exporter. The cost is the JS aggregation of instruments the app chose to record. Metrics
  being off is not an error.
- **JS reload:** the new runtime builds a new `MeterProvider`. Points recorded since the last
  export are lost (up to 60 s), and JS cumulative series restart with a new start time, which
  the data model treats as a reset. Native metrics are unaffected.
- **Crash or kill:** each side loses what it hasn't exported yet. The same as any OTel SDK.
- **`forceFlush()`** on the handle flushes the JS meter provider (one hand-off) and then
  calls native `flush`, which now flushes the native meter provider and the metric exporter
  too. `shutdown()` on mobile shuts down only the JS providers.
- **Never throws:** `exportMetrics` drops on any conversion error; export failures are the
  native exporter's (and `sdk-metrics`' `diag` on web).

#### 4.6.7 Rejected
- **JS exports metrics itself on mobile** (the first draft of this section: stock
  `OTLPMetricExporter` in JS, two independent pipelines). JS needed native's resource and
  merged metrics config in `SeamInitResult`, the metrics headers lived in JS memory, the
  export ran on JS `fetch` that iOS can suspend in the background, and Metro/Hermes had to
  bundle a second OTLP exporter. Spans never needed any of that, because native exports them.
- **Native as the only writer, JS a thin shim** (each `add`/`record` a synchronous Nitro call
  into a native instrument, aggregation native). It survived reloads, but cost a JSI call per
  measurement and two seam calls with a handle table. JS observables couldn't work without
  native→JS callbacks, and mobile JS would behave unlike web. It also had a silent identity
  trap: JS instruments default to DOUBLE and native counters to long, so a "shared" counter
  split into two streams unless the types matched.
- **iOS conversion through `MetricData`'s public `Codable` decoder** (works on stock 2.6.0,
  proven the same day). It builds SDK objects from JSON keyed by undocumented `CodingKeys`
  (`dataPoints`, `startEpochNanos`, …): a hack around the access levels instead of the SDK's
  own constructors.
- **Raw OTLP bytes from JS, POSTed by native.** JS would still need the resource, and native
  would bypass its own exporter.
- **A temporality option** (`temporalityPreference`). Needs a value from native in
  `SeamInitResult`; cumulative only until asked (4.6.4).
- **Two SDKs as in 0.2** differed in transport (JSON vs gRPC), resource and config, and had
  no iOS.

#### 4.6.8 Build order
Metrics are built separately, after v0, and don't block 0.3.0. Their effect on v0's surface
is additive: one new seam method (`exportMetrics`), a native API (`RNOtel.meter`) and, on
iOS, the forked opentelemetry-swift-core. The per-signal `exportConfig` shape (4.4) is the
one breaking change, so it should land in 0.3.0 even if metrics come later. Start with the
SwiftPM identity build check (4.6.5).

#### 4.6.9 Open questions (for the author)
1. Fleet identity (4.6.2): should native add `service.instance.id` (a random UUID v4 per
   process start, the semantic conventions' suggestion when none is given) unless the app
   sets one, or only document it? It changes the v0 resource (spans too). Check the
   attribute's semconv stability first. Without it, a fleet's cumulative series from many
   installs share one identity.
2. Expose the export interval now (`metrics.exportIntervalMillis`, the JS reader's name), or
   wait for a request? Proposed: wait.

## 5. Trace model

Recorded so v0 primitives don't preclude it:
- Spans nest by **cause and effect**, not by temporal overlap.
- One trace per trigger (a tap, a navigation, a timer). Session and screen are attributes,
  never parent spans.
- Renders caused by several interactions get **links** to each cause, not a parent.
- Work with lost context may be attributed by time window in v1, but must be visibly
  marked as heuristic.

## 6. Context propagation

### 6.1 Mechanism
1. **Runtime patch.** Our `ContextManager` **extends upstream `StackContextManager`** from
   `@opentelemetry/sdk-trace` and adds wrappers on
   `Promise.prototype.then`, `setTimeout`, `setImmediate`, `queueMicrotask`,
   `requestAnimationFrame`: capture the active context when a callback is scheduled, restore
   it when it runs, restore the previous one after. RN's Babel preset compiles `await` to
   `Promise.resolve(x).then(...)`, so `await` is covered. The spike's `runtime.js` is the
   reference. `context.setGlobalContextManager` is called once, before any API use.
   Prior art: zone.js, async-listener (§12 P1–P3).
   **ROOT fast path:** every wrapper restores in `finally`, so each job
   taken from the microtask or timer queue starts at ROOT; a callback registered at ROOT
   can use the original `then` unwrapped. Most `then` calls in an app (startup, data
   libraries) happen with no span active, so this removes most of the patch's cost.
   `root-no-leak` and `concurrent-interleaved` guard it.

   ```ts
   // illustrative, ~40 lines in full
   class RNContextManager extends StackContextManager { /* exposes a swap(ctx) primitive */ }
   const cm = new RNContextManager();

   const wrap = (ctx, fn) => function (v) {     // fixed arity: no rest array, no apply
     const prev = cm.swap(ctx);                 // enter the context it was scheduled in
     try { return fn.call(this, v); } finally { cm.swap(prev); } // always restore
   };

   const then = Promise.prototype.then;
   Promise.prototype.then = function (ok, err) {
     const ctx = cm.active();                   // capture at registration
     if (ctx === ROOT_CONTEXT) return then.call(this, ok, err); // fast path: nothing to carry
     return then.call(this, ok && wrap(ctx, ok), err && wrap(ctx, err));
   };
   for (const name of ['setTimeout', 'setImmediate', 'queueMicrotask', 'requestAnimationFrame']) {
     const orig = globalThis[name];
     globalThis[name] = (cb, ...rest) => orig(typeof cb === 'function' ? wrap(cm.active(), cb) : cb, ...rest);
   }
   // setInterval: ticks run in ROOT_CONTEXT (6.2), not wrap(cm.active())
   context.setGlobalContextManager(cm);
   ```

   Why `await` is covered, as RN compiles it:

   ```ts
   // source                         // what RN's Babel preset emits (simplified)
   async function f() {              function f() { return _asyncToGenerator(function* () {
     await g();                          yield g();   // → Promise.resolve(v).then(next)  ← patched
     tracer.startSpan('after');          tracer.startSpan('after');
   }                                   })(); }
   ```
2. **Install order.** The patch must run before React / the scheduler capture
   `queueMicrotask`/`setImmediate`. Ship a Metro helper `withOtel(metroConfig)` that adds
   the SDK's setup module via `serializer.getModulesRunBeforeMainModule` — plugin-free, and
   it works for Expo Router where users have no "first line". Code that
   captured `then` before the patch runs at ROOT (loses parent).
3. **Idempotent under fast refresh**: a marker on `globalThis` prevents stacking wrappers.
4. **Startup probe**: an `await` probe compiled like app code (Metro transforms
   `node_modules`). If context does not survive `await` (e.g. `unstable_preserveAsync` on a
   future Hermes with commit `a9d054c8c9`, or a web bundle without async downleveling), log
   loudly and set `com.callstack.context.degraded=true` as an attribute of the JS tracers'
   **instrumentation scope** (a diagnostic about the SDK, not about the work). Not a resource attribute: with native-first init the resource is built before JS
   runs the probe.
5. **Explicit API**: none of our own. Edge cases use upstream `@opentelemetry/api`:
   `context.with(trace.setSpan(...), fn)`, `context.bind(ctx, fn)`, and documented
   `context.with(ROOT_CONTEXT, …)` for init code. Our instrumentations bind context
   explicitly and don't depend on the global patch.

### 6.2 Wrong-parent policy
The spike showed the patch **can** produce wrong parents through shared queues: a queue
flushed once (React's scheduler, `InteractionManager`, debounce/throttle, store notifiers)
runs everyone's work in the context of whoever enqueued first (spike scenario `h_batching`:
`H2` ran as `H1`). Intervals have a similar problem: a poller started inside a tap keeps
attaching to that tap's trace.

- Guarantee wording: **no wrong parent through `await`, promise and timer flows.**
  Shared queues and `setInterval` are documented exceptions, mitigated by:
  1. `setInterval` ticks run in `ROOT_CONTEXT`: each tick's spans start a **new root**
     instead of inheriting the context that registered the interval. No link in v0 (links
     for ticks come with v1 render links).
- A callback that runs after its parent ended is still that parent's causal child and is
  attached to it; backends show it after the parent's end.
- The batching scenario stays in the suite as a documented-exception case with its own
  expected output, not as a silent failure.

What the policy produces:

```
// a poller started inside a tap
tap "Refresh"                                      trace A
  └─ load feed
poll tick #1   (new root)                          trace B   ← not a child of the tap
poll tick #2   (new root)                          trace C
```

### 6.3 Rejected
zone.js / `ZoneContextManager` (replaces the global `Promise` — likely breaks Hermes
rejection tracking/LogBox; DOM-heavy; same native-await blind spot; in maintenance).
A Babel plugin that save/restores context around each `await` as the default (the naive
unctx-style form gives wrong parents; a correct "swap" form exists but adds nothing while
async is downleveled; kept as a v1 opt-in). Future: an `AsyncContext` slot when an engine
ships TC39 AsyncContext (Stage 2).

## 7. Web

Same `@opentelemetry/api` surface and the same ContextManager; spans live in the JS SDK and
export directly from JS. Web
builds its own `sdk-trace` `TracerProvider` + `BatchSpanProcessor` + upstream
`@opentelemetry/exporter-trace-otlp-proto` (fetch), not `startBrowserSdk`. Why:
browser-sdk 0.9.1 takes no `idGenerator` (no `0a` test-mode IDs, so no exact web goldens),
adds `telemetry.sdk.*` to the resource (against 4.3), also starts a Logs SDK, exports JSON
(loses NaN), and returns no `tracerProvider`/`forceFlush` for our handle. The resource is
`service.*` + `resourceAttributes` + `telemetry.distro.*` (outside test mode). `start`
re-registers our context manager if another one took the global slot. The package's
`exports` `browser` condition points Metro web (Expo web) at `index.web.js`.

Web is bundled with Metro (Expo web), with the same `withOtel` from `/metro` as mobile.
Browsers run `await` natively, which bypasses the patched `then`. **Decided:** web apps
compile `async` down in their bundler — the same mechanism RN uses by default, and what
Angular requires for zone.js (§12 P4). `babel-preset-expo` keeps native `async` on web, so the
app adds `@babel/plugin-transform-async-to-generator` and
`@babel/plugin-transform-async-generator-functions` for the web platform in `babel.config.js`
(README). Without them, the probe reports degraded (lost parents after `await`, never wrong).

```js
// babel.config.js (Expo app, illustrative)
module.exports = api => {
  const web = api.caller(c => c?.platform === 'web');
  return {
    presets: ['babel-preset-expo'],
    plugins: web ? ['@babel/plugin-transform-async-generator-functions', '@babel/plugin-transform-async-to-generator'] : [],
  };
};
```

## 8. v0 scope

Scope:
1. Native init on Android and iOS (otel-java, opentelemetry-swift): resource, OTLP/HTTP
   exporter with static headers, batching; JS fallback init.
2. JS on mobile: stock `sdk-trace` `TracerProvider` + our hand-off processor.
3. Context: runtime patch, Metro helper, probe + degraded scope attribute, wrong-parent
   policy (6.2).
4. Cross-boundary parenting, both directions, with the native helper.
5. The seam (4.3).
6. Web: upstream browser SDK, same ContextManager, Metro (Expo web).
7. Proof (section 9): on iOS and Android, the example app produces one trace with a JS
   root, a child after `await`, a native child parented from JS, a JS span parented by
   native; plus a second concurrent trace that shares nothing with the first. On web (no
   native side): the JS root, the child after `await`, and the concurrent trace.

## 9. Verification

Principle: we trust upstream SDKs; we verify **our output**. Everything ends in a fake
collector and is compared to expected exporter output. These are output tests, not unit
tests: they don't care about internals, so internals can be rewritten freely.

### 9.1 Scenarios and expected files are the spec
- **One scenario per guarantee, named after it.** `verify/scenarios/nest-after-await.ts`
  pairs with `verify/expected/nest-after-await.otlp.json`. The file name is the
  guarantee's ID; no separate registry or coverage check.
- Expected files are the exact **OTLP/JSON** payload (OTLP's JSON encoding: hex trace/span
  IDs, not the generic protobuf JSON base64 mapping). Plain equality; valid OTLP that can be
  POSTed to a collector or viewed in Jaeger as-is. **One file per scenario for every platform**
  (JS, web, Android, iOS): OTLP is standardized and every platform must report the same.
  Prior art: Collector goldens, upstream test hooks (§12 P17–P19).
- **Spec first:** the expected file is written (agent drafts, human reviews) before the code
  that makes it pass. With explicit timestamps and sequential IDs, exact values are
  predictable. `bun verify --update` writes actual output as a draft to review.
- Determinism in **test mode**, enabled by a **build flag** in the example/test apps, never a
  public runtime switch. JS: `process.env.OTEL_TEST_MODE` inlined at bundle
  time; native: Gradle property `otelTestMode` / `OTEL_TEST_MODE=1` at `pod install`. Same
  flag for the bare and Expo apps; no test fields in the public API or the seam config:
  - **explicit timestamps**: v0 scenarios create all spans themselves, so they pass
    `startTime` / `end(t)` explicitly (JS and native), in whole microseconds. iOS cannot
    represent them exactly: opentelemetry-swift exports `Date`, a ~238–256 ns grid, so iOS times
    are compared within 256 ns (measured floor in verify/VERIFY.md). Clock stubs (Java `setClock`/`TestClock` in test source sets
    only; Swift `with(clock:)`) are only a fallback for implicit reads.
  - sequential test ID generators, namespaced per side (JS `0a…01`, native `0b…01`) via
    upstream hooks: JS `sdk-trace` `idGenerator`, Java `setIdGenerator`, Swift
    `with(idGenerator:)`.
  - the fake collector merges a scenario's requests into one payload, grouped by resource
    and scope, spans sorted by ID, **attributes and events sorted** (Swift dictionary order
    is random). Reorders, never rewrites.
  - concurrency scenarios are serialized deterministically (JS is single-threaded; native
    spans in scenarios are started synchronously from JS).
- **Parity by construction**: every platform compares against the same file, so they agree
  with each other. Files are drafted with `--update` and reviewed (hand-writing
  30+ exact OTLP trees puts the bugs in the expected files). The one exception
  is iOS, in a single function of the compare step: opentelemetry-swift 3.0 rounds times
  (above) and its OTLP encoder never writes span/link `flags`, span/link `traceState` or the
  scope `schemaUrl`, so those are not compared on iOS (no encoder reimplementation, see
  verify/VERIFY.md). iOS never writes the shared file.

A scenario and its expected file, roughly:

```ts
// verify/scenarios/nest-after-await.ts (illustrative)
export default scenario('nest-after-await', async ({ tracer, at }) => {   // at(n) = base + n µs
  const root = tracer.startSpan('root', { startTime: at(0) }, ROOT_CONTEXT);
  await context.with(trace.setSpan(ROOT_CONTEXT, root), async () => {
    await Promise.resolve();
    tracer.startSpan('after_await', { startTime: at(1) }).end(at(2));
  });
  root.end(at(3));
});
```

```json
// verify/expected/nest-after-await.otlp.json (excerpt)
{ "resourceSpans": [{
  "resource": { "attributes": [{ "key": "service.name", "value": { "stringValue": "verify" } }] },
  "scopeSpans": [{
    "scope": { "name": "verify" },
    "spans": [
      { "traceId": "0a000000000000000000000000000001", "spanId": "0a00000000000001",
        "name": "root", "kind": 1,
        "startTimeUnixNano": "1767225600000000000", "endTimeUnixNano": "1767225600000003000" },
      { "traceId": "0a000000000000000000000000000001", "spanId": "0a00000000000002",
        "parentSpanId": "0a00000000000001", "name": "after_await", "kind": 1,
        "startTimeUnixNano": "1767225600000001000", "endTimeUnixNano": "1767225600000002000" }
    ] }] }] }
```

A failure, as an agent sees it:

```
✗ nest-after-await [android]  span 0a00000000000002 "after_await"
    parentSpanId  expected 0a00000000000001  got (none)
  expected: verify/expected/nest-after-await.otlp.json
  actual:   verify/artifacts/nest-after-await.android.otlp.json
  scenario: verify/scenarios/nest-after-await.ts
```

### 9.2 Layers and runners
The same scenarios run in every layer, fastest first.

| Layer | Runner | Covers | When |
|---|---|---|---|
| JS (Node) | **Jest** + `babel-jest` + `@react-native/babel-preset` | context patch, hand-off (fake Nitro module) | every iteration |
| E2E: iOS, Android, web | **[`e2e`](https://www.npmjs.com/package/e2e)** (agent-device for mobile, Playwright for web) | everything for real: Nitro glue, both init paths, threading, reload, failure paths, browser SDK, Metro helper (matrix in 9.4) | **every PR** once the seam exists |

- **Why Jest:** it compiles scenarios the way RN does (`await` → `.then`). Bun's test runner
  and Vitest keep native `await`, which bypasses the context patch and makes results wrong
  for the wrong reason.
- **`e2e`**: one config with `ios`, `android` and `web` targets; one test file per scenario
  runs on all three. The example app has a scenarios screen; the test taps a scenario, waits
  for its done marker, and compares the fake collector's output in the same test. No agent
  steps, so no model or API key and fully deterministic. Pin the version (pre-1.0); set
  `E2E_TELEMETRY_DISABLED=1` in CI.

  ```ts
  // verify/e2e/nest-after-await.e2e.ts (illustrative)
  import { test, expect } from 'e2e';
  import { collector, expected } from '../harness';

  test('nest-after-await', async ({ app, screen, target }) => {
    await app.open();
    await screen.getByTestId('scenario-nest-after-await').click();
    await expect(screen.getByTestId('scenario-done')).toBeVisible();
    expect(await collector.flushed()).toEqual(expected('nest-after-await', target.name));
  });
  ```

```mermaid
flowchart LR
  sc["Scenarios<br/>(verify/scenarios)"] --> js["JS: Jest (Node)"]
  sc --> e2e["e2e: iOS / Android / web<br/>(every PR)"]
  js --> fc
  e2e --> fc
  fc[("Fake collector<br/>OTLP → OTLP/JSON")] --> cmp{"exact compare<br/>(one file, all platforms)"}
  exp[("verify/expected<br/>(CODEOWNERS)")] --> cmp
  cmp --> out["structured diff<br/>+ verify/artifacts"]
```

- **Native cores are proven on devices:** the Kotlin and Swift cores have no host-side test
  runs. The device e2e runs every scenario through the real seam and native core and compares
  against the same expected file as JS and web.
- **Fake collector**: a small Node OTLP/HTTP receiver decoding protobuf with the official
  `opentelemetry-proto` definitions and producing OTLP/JSON (GitHub macOS runners can't run
  Docker, so no Collector image).
- **No separate Hermes layer:** E2E runs on real Hermes; Jest on Node is the fast loop. The
  future native-`await` case is covered by the probe's unit test; an
  `unstable_preserveAsync` device build is added once a Hermes release ships it.
- E2E needs `10.0.2.2` on Android, cleartext config and iOS ATS local-networking
  allowance, scoped to the example app only.
- **Unit tests** only where logic is subtle and hard to see in trace output: int vs double
  conversion, `HrTime` math, endpoint normalization.
- Scenarios: await chain, timers/microtasks, `Promise.all`/`race`, interleaved concurrent
  work, ROOT leak check, captured `then`, async generators, batching (documented
  exception), `setInterval` (new root), thrown errors in callbacks, never-settling promise
  (no context leak into later work), cross-boundary both ways, one rich span (every
  attribute type, events, links, status) to catch seam drift.
  The degraded probe is a unit test: a native-`async` step built with `new Function` defeats the patch.

### 9.3 Working loop
1. One command: `bun verify` starts the fake collector, runs the layers, compares every
   scenario, prints one report. Identical locally and in CI.
2. Hermetic and deterministic: no network, device or Docker in the fast loop (stages 1–2
   of 9.4). `bun verify` runs stages 1–2; `bun verify --e2e` adds stage 3 locally.
3. Failures print minimal structured diffs (scenario, span, field, expected vs actual, file
   paths); raw payloads saved to `verify/artifacts/`.
4. `bun verify` runs every scenario, so earlier guarantees keep passing. A scenario not
   built yet is marked pending (`test.todo`).
5. **Protection:** `verify/` is behind `CODEOWNERS`, so an expected file can't be edited to
   make a test pass without the author's review.
6. The Nitro spec can't import vendor types (anti-goal, section 2): it is TypeScript, so
   `tsc` fails on any `io.opentelemetry.*` import; no separate check.
7. `VERIFY.md` explains layers and failure meanings; `CLAUDE.md` points to it.

### 9.4 The full pipeline
Everything below is automated; nothing needs a person except reviewing expected files.

```mermaid
flowchart LR
  s1["1 · Static<br/>every push"] --> s2["2 · Fast loop<br/>every iteration"] --> s3["3 · E2E matrix<br/>every PR"]
```

| Stage | Runs | Checks |
|---|---|---|
| **1. Static** (seconds) | pre-commit hook, and every push | `tsc`; `oxlint`; Nitro codegen is current (`nitrogen && git diff --exit-code nitrogen/`); `npm pack` contents include `lib/`, `nitrogen/`, `android/`, `ios/`, the podspecs and the `metro/` helper; unit tests of the fake collector's normalizer (it sorts and merges, so a bug there would hide or invent diffs everywhere) |
| **2. Fast loop** (seconds) | every iteration, local and CI | Jest (Node) through the fake collector against expected files; the handful of unit tests (int vs double, `HrTime`, endpoint) |
| **3. E2E matrix** (minutes) | every PR | `e2e` on five targets: **bare app** (native-first init) on iOS and Android, **Expo prebuild app** (JS-fallback init) on iOS and Android, **web** (the Expo app's Metro web export). All golden scenarios and the failure scenarios below; parity check across all five outputs. |

Two apps cover both init paths: the bare example inits natively in
`MainApplication`/`AppDelegate`; the Expo app has no native init and relies on the JS
fallback (also the Expo-managed path the spec promises). Both produce the same expected
files, which proves the paths are equivalent.

**PR time:** each job has a `timeout-minutes`. When PR runs get slow, the fix is caching
native builds, sharding targets or trimming slow scenarios, never dropping a target: the full
matrix on every PR is decided.

**Releases:** manual with changesets (`bun run version`, then `bun run publish`), from `main`
once its PR pipeline is green. No release workflow.

**Failure scenarios** (E2E; the fake collector can refuse requests on demand):
- collector down: the app doesn't block or crash; spans arrive once it is back.
- native init failure is reported exactly once; the app keeps running with a no-op SDK.
- spans handed off right before the app goes to background are exported without calling
  `flush()`.
- `flush()` resolves, and never blocks the main thread, across a JS reload.
- fast refresh doesn't stack the context patch (same output before and after).

### 9.5 Not covered in v0
- **Performance** (hand-off cost, patch overhead, low-end devices, Kotlin vs C++ adapter):
  not measured in CI; the v1 spike (section 10).
- **Memory retention** (a never-settling promise keeping its span alive): output tests
  can't see it; add a `WeakRef` + `--expose-gc` check if it becomes a concern.
- **Multiple JS runtimes**: one native singleton is designed for, not tested.
- **Retry and batching internals** of otel-java and opentelemetry-swift: trusted upstream.
- **Physical devices** and the old architecture.

Left out until needed:

| Left out | Add when |
|---|---|
| Guarantee IDs and a coverage check | too many scenarios to scan the folder |
| Mutant meta-check | a wrong parent once slips past a scenario |
| CI label gate on `--update` | `CODEOWNERS` proves not enough |
| Weaver semconv live-check | v1 instrumentations emit semantic-convention attributes |
| Type tests on the public API | the API stabilizes |
| `bun verify --changed` | the full run gets slow |
| Merge queue re-running the matrix | PRs land concurrently often enough that combined changes break `main` |
| Release gate on real telemetry (a dogfood app reporting through the SDK) | a real app uses the SDK |
| `unstable_preserveAsync` device build | a Hermes release ships commit `a9d054c8c9` |

### 9.6 Metrics verification (proposed with §4.6)
Verify **our** code (the hand-off exporter, the JS points → `MetricData` conversion on both
cores, the iOS fork, the native pipeline's wiring, the background hooks), not upstream
aggregation or OTLP encoding.

- **Fake collector:** a `POST /v1/metrics` route next to `/v1/traces`, decoding with the
  vendored `metrics/v1/metrics.proto` and `collector/metrics/v1/metrics_service.proto` (same
  proto `VERSION` as today). Requests are kept per signal; `end()` writes
  `verify/artifacts/<scenario>.<platform>.otlp.json` (traces, unchanged) and
  `…<platform>.metrics.otlp.json`.
- **Expected files:** `verify/expected/<name>.metrics.otlp.json`, an
  `ExportMetricsServiceRequest` in OTLP/JSON, one file per scenario for every platform (9.1).
  **A scenario without a metrics file must export no metrics**, so every trace scenario also
  asserts "no stray metrics", and `native-init-failure` covers metrics for free.
- **Normalizer:** merges requests by resource → scope → metric (JS and native send separate
  requests); sorts metrics by name, data points by their sorted attribute set, and
  attributes. **One documented rewrite:** data-point `startTimeUnixNano` and `timeUnixNano`
  are removed. None of our code sets or computes a metric time, and a deterministic clock
  isn't uniformly possible: `sdk-metrics` has no clock option, and opentelemetry-swift takes
  the cumulative start time from `Date()`.
- **Determinism:** test mode sets both export intervals to 120 s, so a scenario exports once,
  on `forceFlush()`. Each e2e test cold-starts the app; metric names are namespaced per
  scenario (`verify.<scenario>.*`).
- **iOS exception:** `iosView` also skips `ScopeMetrics.schemaUrl` on all metrics: native
  exports JS metrics too, through the same encoder (4.6.5).
- **Runners:** e2e only. The conversion is native code, so only a device run exercises it;
  every iOS e2e build also proves the forked opentelemetry-swift-core resolves.
- **`TestNative`** gains `count(meter, name, value, attrs)` →
  `RNOtel.meter(meter).counterBuilder(name).build().add(value, attrs)`, using only the public
  helper.
- **Test apps** configure both URLs: the bare app in `RNOtel.start`, the Expo app and web in
  `startReactNativeSdk`, so both init routes are proven for metrics.
- **`ScenarioCtx`** gains `meter` (`handle.meterProvider.getMeter('verify')`).

| Scenario | Guarantee | Targets |
|---|---|---|
| `metrics-js` | counter (`ValueType.INT`, exported `asInt`), up-down counter, histogram with bucket advice, gauge and one observable gauge from JS; unit, description, scope version, one `ScopeMetrics` per scope; on mobile handed off and exported by native under **native's resource** | android, ios, web |
| `metrics-native` | a counter from `TestNative.count` exports under the same resource, in its own scope | android, ios |
| `metrics-headers` | the metrics requests (JS and native) carry the shared header and the metrics-only header, the trace request only the shared one | android, ios, web |
| `metrics-off` | no `metrics.url`: spans export; JS records and hands off, native drops it; no metrics request, no error | android, ios, web |
| `background-flush` (extended) | a native counter added before backgrounding is exported without `forceFlush()` | android, ios |

Not covered: the JS `AppState` flush (best effort, iOS may suspend it), cardinality and views
(upstream), JS reload loss (documented behavior).

## 10. v1 backlog
- Spike: Nitro call cost on Android, Kotlin vs C++ HybridObject; context patch overhead on a
  low-end Android device (spike numbers are from an M-series Mac).
- Instrumentations: user actions (presses and long presses built, #37: `UserActionInstrumentation` in the optional `/user-action`
  subpath, wraps the handler inside React Native's `Pressability` and react-native-web's `PressResponder`; the JSX
  runtime was tried and gives two spans when a component wraps `onPress`; named after OpenTelemetry's browser
  instrumentation, whose `autoCapturedActions` option we add when someone needs to turn one action off;
  semconv makes `app.widget.name` opt-in, so by default it is only the accessibility label: visible text can hold personal data and has no length limit,
  so it needs `captureWidgetText: true`; `captureWidgetName: false` turns both off;
  a long-press span starts after the hold, so it lasts as long as the user waited), network (upstream XHR instrumentation + native OkHttp/URLSession, `traceparent` as
  the JS→native carrier), navigation (built, #39: `NavigationInstrumentation` in the optional
  `/navigation` subpath, its ref registered later because Expo Router only gives it from a hook, no navigation library imported; `@embrace-io/react-native-navigation`
  8.0.0 was tried and measures time on a screen, not a navigation), lifecycle
  (opentelemetry-android; ~50 lines on iOS), render (Profiler + links), long tasks.
- React API: `trace()`, hooks, possibly a `'use trace'` directive.
- Sessions (`session.id` read per span or on change — native rotates it), sampling
  (done: 4.3), propagation targets and
  ignored URLs (done for JS requests: 4.4), enable/consent switch, global attributes
  (incl. pushing `app.screen.name` to native), runtime export headers, diagnostics level,
  span limits, disk buffering (done: 4.3).
- Cross-platform data-shaping specs modelled on Collector processors: `attributes`,
  `filter`, `redaction` (data, not code; JS `SpanProcessor` + exporter wrapper on web, native
  exporter wrapper on mobile so it covers JS and native spans).
- Opt-in "swap" Babel plugin for apps that can't downlevel async.
- Links from interval ticks to the context that registered them; webpack helper.
- Native in-memory exporter readable from JS for app teams' tests.
- Expo config plugin (optional, thin, for native-first init), crashes (done on iOS: 4.3), logs beyond errors.
- Metrics: the design is §4.6 (proposed), with verification in §9.6. Follow-ups after it
  ships: a temporality option (one value from native in `SeamInitResult`, 4.6.4); a views
  option; native exemplars; a configurable export interval and cardinality limit; a more
  reliable JS background flush if best effort proves too lossy; dropping the
  opentelemetry-swift-core fork if upstream makes the metric data constructors public.
- Native → JS callbacks (avoided in v0 because of Nitro reload hazards).

## 11. Research and evidence
- Context spike (Node + real Hermes 260318099.0.7): the runtime patch passed all scenarios
  except captured `then` (lost parent) and **batching (wrong parent — see 6.2)**; overhead
  ~0.15–0.3 µs per await on an M-series Mac. The naive await plugin gave wrong parents
  (ROOT work seen as an interaction). Native `await` on current Hermes still calls a patched
  `then`; Hermes main commit `a9d054c8c9` will change that.
- Prior art: Sentry RN (JS spans + native envelope transport, native init with JS fallback,
  no async context), Embrace RN (OTel API facade over native spans, async `spanContext`,
  stack context only), OTel demo RN app (`StackContextManager`, CORS-regex hack),
  Datadog/Faro (time windows).
- Precedent for the runtime patch: zone.js `patchThen` (Angular), async-listener (Node,
  pre-`async_hooks`).
- Upstream code reuse estimate: ~4% of running code is ours (~3.7k of ~89k lines).
- CI shape (pre-commit static checks, release only from fully green
  commits, staged release) adapted from
  [Kun Chen on validation categories](https://x.com/kunchenguid/status/2122391325081579618)
  (2026-11-16); the full device matrix stays on every PR by decision.

## 12. Prior art and proof

Every custom solution in this design, with the upstream or industry precedent it follows.
Links are permalinks to the commit read during research (2026-11-10). "Ours" means no
direct precedent was found; treat those as the highest-risk parts.

| # | Our solution (section) | Precedent | Proof |
|---|---|---|---|
| P1 | Context runtime patch: wrap `Promise.prototype.then` + timers, capture at schedule, restore at run (6.1) | zone.js (Angular) patches `then` and replaces `Promise`; async-listener (Node, pre-`async_hooks`, basis of `continuation-local-storage`) wraps `then` and timers | [zone.js `patchThen`](https://github.com/angular/angular/blob/efbab16e56734d7121d9dd29c2761dec6e787807/packages/zone.js/lib/common/promise.ts#L585-L611) · [async-listener `wrap(Promise.prototype, 'then')`](https://github.com/othiym23/async-listener/blob/01a02ee123db3d4a98e0cc5dda6f8ef82c55f81e/index.js#L468) · [async-listener timers](https://github.com/othiym23/async-listener/blob/01a02ee123db3d4a98e0cc5dda6f8ef82c55f81e/index.js#L215-L224) |
| P2 | ContextManager extends upstream sync manager (6.1) | OTel JS `StackContextManager` | [StackContextManager.ts](https://github.com/open-telemetry/opentelemetry-js/blob/ee0bd33cac8bb245a3d83fc2b8ba0b07534b8efd/packages/sdk-trace/src/StackContextManager.ts#L20) |
| P3 | Startup probe that detects whether the patch can work (6.1) | async-listener checks at load whether `Promise` is native and whether its patch takes effect | [async-listener native-Promise check](https://github.com/othiym23/async-listener/blob/01a02ee123db3d4a98e0cc5dda6f8ef82c55f81e/index.js#L347-L361) |
| P4 | Web: require the bundler to downlevel `async` (Babel plugins on Expo web) (7) | Angular CLI disables native async/await in esbuild so zone.js can track it | [Angular CLI `getFeatureSupport`](https://github.com/angular/angular-cli/blob/c5d6f9f04d3a971b453b9189d8a344f8ca5e0fe2/packages/angular/build/src/tools/esbuild/utils.ts#L190-L199) |
| P5 | Metro helper installs the patch before app modules (6.1) | RN's own Metro config runs `InitializeCore` before the main module the same way; Sentry ships a `withSentryConfig` Metro wrapper | [RN `getModulesRunBeforeMainModule`](https://github.com/facebook/react-native/blob/6b9afd8a836604df111fad1d2fbcbce773bd0eaf/packages/metro-config/src/index.flow.js#L44) · [Sentry `withSentryConfig`](https://github.com/getsentry/sentry-react-native/blob/794a52a9e80ca0a7c4ee005264cd9cd3ee1533de/packages/core/src/js/tools/metroconfig.ts#L133) |
| P6 | Spans created in JS, handed to native which owns transport (4.1) | Sentry RN: JS SDK builds envelopes, native SDK sends them (offline cache, retry) | [Sentry native transport](https://github.com/getsentry/sentry-react-native/blob/794a52a9e80ca0a7c4ee005264cd9cd3ee1533de/packages/core/src/js/transports/native.ts#L38) · [`sendEnvelope`](https://github.com/getsentry/sentry-react-native/blob/794a52a9e80ca0a7c4ee005264cd9cd3ee1533de/packages/core/src/js/wrapper.ts#L225) · this repo's earlier Kotlin `SpanData` conversion (commit `fe4d4b8`, removed `exportTraces`) |
| P7 | Native-first init with JS fallback (4.4) | Sentry RN: native-first `RNSentrySDK.start`, JS `initNativeSdk` otherwise; Embrace checks `isStarted()` and starts from JS if needed | [Sentry `RNSentrySDK.m`](https://github.com/getsentry/sentry-react-native/blob/794a52a9e80ca0a7c4ee005264cd9cd3ee1533de/packages/core/ios/RNSentrySDK.m) · [Sentry `initNativeSdk`](https://github.com/getsentry/sentry-react-native/blob/794a52a9e80ca0a7c4ee005264cd9cd3ee1533de/packages/core/src/js/wrapper.ts#L289) · [Embrace `isStarted`](https://github.com/embrace-io/embrace-react-native-sdk/blob/db0e9a6e3677f61f822f9bd98a95c9ce95ee4f64/packages/core/src/index.ts#L29) |
| P8 | Times as `[seconds, nanos]` across the seam (4.3) | OTel JS API `HrTime` | [`HrTime`](https://github.com/open-telemetry/opentelemetry-js/blob/ee0bd33cac8bb245a3d83fc2b8ba0b07534b8efd/api/src/common/Time.ts#L19) |
| P9 | int vs double rule on native (4.3) | OTel JS OTLP transformer: `Number.isInteger` → `intValue` | [otlp-transformer `internal.ts`](https://github.com/open-telemetry/opentelemetry-js/blob/ee0bd33cac8bb245a3d83fc2b8ba0b07534b8efd/experimental/packages/otlp-transformer/src/common/internal.ts#L76) |
| P10 | Explicit parent across threads, never thread-local (4.3) | OTel API `setParent` on span builders; standard practice for cross-thread propagation | [Java `SpanBuilder.setParent`](https://github.com/open-telemetry/opentelemetry-java/blob/fecfb6d83f356906368f620053a2c7cc786110ac/api/all/src/main/java/io/opentelemetry/api/trace/SpanBuilder.java) |
| P11 | Links instead of parents for batched/multi-cause work; interval ticks as new roots (5, 6.2) | OTel spec: links represent batched operations; React notes it can't attribute batched updates without AsyncContext | [Spec: Links between spans](https://github.com/open-telemetry/opentelemetry-specification/blob/a03fa4e26b3982da42aa0010aaebcd9f694cb037/specification/overview.md#L207-L214) · [React `ReactFiberAsyncAction.js`](https://github.com/facebook/react/blob/fe719f77ba3e4b5fb3ebe13787bfbd0ed911da19/packages/react-reconciler/src/ReactFiberAsyncAction.js#L42) |
| P15 | Custom names under a reverse-domain prefix, never `otel.*` (4.5) | OTel naming guidance | [naming.md: app developers](https://github.com/open-telemetry/semantic-conventions/blob/2d91ead21027a8a58fbb7488b12d80238e7c0ac5/docs/general/naming.md#L183-L187) · [`otel.*` reserved](https://github.com/open-telemetry/semantic-conventions/blob/2d91ead21027a8a58fbb7488b12d80238e7c0ac5/docs/general/naming.md#L217-L227) |
| P16 | Option names mirror `startBrowserSdk`; invalid config returns a no-op SDK instead of throwing (4.4) | OTel Browser SIG browser SDK | [browser-sdk README](https://github.com/open-telemetry/opentelemetry-browser/tree/main/packages/sdk) |
| P17 | Exact expected-output files (goldens) for traces (9.1) | OTel Collector tests compare traces against golden files | [collector-contrib `pkg/golden`](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/c64840337cf400792cb684037ed998428b268197/pkg/golden) · [`ptracetest` compare options](https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/c64840337cf400792cb684037ed998428b268197/pkg/pdatatest/ptracetest/options.go#L102-L149) |
| P18 | Deterministic test mode: ID generators + clock (9.1) | Upstream SDK hooks and test utilities | [JS `idGenerator`](https://github.com/open-telemetry/opentelemetry-js/blob/ee0bd33cac8bb245a3d83fc2b8ba0b07534b8efd/packages/sdk-trace/src/types.ts#L29) · [Java `setClock` / `setIdGenerator`](https://github.com/open-telemetry/opentelemetry-java/blob/fecfb6d83f356906368f620053a2c7cc786110ac/sdk/trace/src/main/java/io/opentelemetry/sdk/trace/SdkTracerProviderBuilder.java#L58-L74) · [Java `TestClock`](https://github.com/open-telemetry/opentelemetry-java/blob/fecfb6d83f356906368f620053a2c7cc786110ac/sdk/testing/src/main/java/io/opentelemetry/sdk/testing/time/TestClock.java) · [Swift `with(clock:)` / `with(idGenerator:)`](https://github.com/open-telemetry/opentelemetry-swift/blob/d573e7c20a874bc4ac5649fd32643369d8d8d7d9/Sources/OpenTelemetrySdk/Trace/TracerProviderBuilder.swift#L19-L27) |
| P19 | Expected files in OTLP/JSON with hex IDs (9.1) | OTLP specification, JSON encoding | [OTLP spec: JSON Protobuf Encoding](https://github.com/open-telemetry/opentelemetry-proto/blob/main/docs/specification.md#json-protobuf-encoding) |
| P20 | Protected expected files (9.3) | GitHub `CODEOWNERS` | [About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners) |
| P22 | Hermetic fake collector decoding the official protos (9.2) | Official OTLP protobuf definitions | [opentelemetry-proto](https://github.com/open-telemetry/opentelemetry-proto) |
| P23 | Native core + thin Nitro adapter; on iOS a Nitro-free core pod (4.2) | **Ours**: no direct precedent found in the RN OTel SDKs reviewed | — |
