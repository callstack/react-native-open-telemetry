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
- Sessions, sampling config, disk buffering, runtime header updates, consent switch.
- Cross-platform data-shaping processors (`attributes`, `filter`, `redaction`).
- Logs, except errors (§4.3). Metrics and logs came after v0 (§4.6, §4.8). Old architecture (New Architecture only).

**Anti-goals** (would make this a failure even if it technically works)
- A span attached to the **wrong parent** through `await`, promise or timer flows. Losing a
  parent (span becomes a root) is acceptable degradation. Shared queues and intervals are
  handled by the documented policy in section 6.2, not left to chance.
- Vendor-specific attribute names where a semantic convention exists; anything in the
  reserved `otel.*` namespace.
- Leaking vendor SDK types (otel-java, otel-swift) into the JS↔native seam. The native config takes OpenTelemetry's own
  types where one exists, as `RNOtel.tracer` already returns them, so that what works with the platform SDK works here.
- Forking or reimplementing an OTel building block that already exists upstream.

## 3. Constraints and context

- RN New Architecture, Hermes. Research was done against RN 0.84–0.88 / Hermes V1.
  Minimum supported RN version: **0.88**, the version every PR tests. No older
  React Native is tested.
- Upstream versions at time of writing: `@opentelemetry/api` 1.10, OTel JS stable 3.1.x /
  experimental 0.301.x (`@opentelemetry/sdk-trace` replaced `sdk-trace-base`/`-web` in 3.0),
  `@opentelemetry/browser-sdk` (lives in `open-telemetry/opentelemetry-browser`, pre-1.0),
  otel-java (stable), opentelemetry-swift 3.0 (a later revision, §4.6.5).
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
  shutdown() { this.isShutdown = true; } // later spans are dropped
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
  stable; opentelemetry-android is alpha, and v0 needs none of its instrumentation. App lifecycle (4.7)
  takes single instrumentations from it. Watch OkHttp version alignment with RN's own OkHttp.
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
  handOffMetrics(metrics: SeamScopeMetrics[]): void; // sync, one call per JS export (§4.6.3)
  flushSync(timeoutMs: number): void;            // blocks; only before a fatal error closes the app
  flush(timeoutMs: number): Promise<void>;
  shutdown(): Promise<void>;                     // consent off (§4.3); getSession() returns undefined after it
}
```

No `io.opentelemetry.*` or OpenTelemetrySdk types appear in the seam; every field maps 1:1 to the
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
- **Telemetry goes to disk first, then to the server** (`diskBuffering`, #52), in the export step of the batch processors and the metric reader. A
  batch is deleted after the server's answer, so a kill in between sends it twice: a duplicate is better than a loss. Network
  errors and the statuses OTLP calls retryable (429, 502, 503, 504) keep it; any other status drops only that batch.
  A batch that cannot be stored is sent directly. With the option off, `initialize` deletes the buffers of earlier launches, also when the export config is invalid, and sends nothing:
  whoever turned storage off, for example for lack of consent, gets neither a stored copy nor a late export. Only `spans`, `logs`, `metrics`
  and `instrumentation` are deleted, because opentelemetry-android stores next to them, in `opentelemetry/signals`.
  - **Android:** `opentelemetry-disk-buffering` stores, and we send (upstream has no sender). Every batch gets its own storage
    instance, closed at once: an open file cannot be read until its 30 s write window ends. Its files are named by
    millisecond, so the writer waits 1 ms. Opening a storage promotes temporary files, so opening and writing share a lock.
    It evicts once the folder plus one file of the maximum size is over its limit, so that limit is 14 MB to evict above 10 MB.
  - **iOS:** opentelemetry-swift's `PersistenceExporter` stores and sends. Its default preset loses data: a batch over 256 KB
    is dropped, and a file still being appended to can be sent and deleted. Hence one file per batch and 4 MB. It stores JSON, which
    has no NaN or Infinity: a span with one is sent directly. It ignores flush timeouts, so the core waits with its own.
    It reports success when a write fails (`FileWriter` has an empty `catch`), so the core checks that the file is there and
    complete. `OtlpClient` replaces `BaseHTTPClient`, whose error hides the status; with it, one batch answered 400 blocked every later one. A dropped batch is
    logged with upstream's `InternalLogger.error`, because its `warn` is off by default.
  - **Not on web:** no upstream exporter stores telemetry, and an uncaught error does not close the page.
- **Consent** (#47) has no API of its own. The documented setup starts native on every launch, for app start, lifecycle, native requests and
  crashes, and JS once the user agrees. An app that may collect nothing before that puts the native start behind its stored answer too. Withdrawn
  means [`shutdown()`](https://opentelemetry.io/docs/specs/otel/trace/sdk/#shutdown), which ends the pipeline for the rest of the process. It
  is called from JS; a native `RNOtel.shutdown()` can follow.
  - **No `enabled` option:** an SDK started silent could only be turned on by a restart, while one that was not started can start when the user agrees.
  - **Order:** JS instrumentations are disabled and the JS providers shut down. Native follows once the last JS metrics are handed over; it does
    not wait for custom processors, which may hang. Native flushes, shuts the upstream providers down and deletes the buffers. The flush comes
    first because otel-java's `BatchSpanProcessor.shutdown()` only queues the last batch in our disk buffer, and closing the exporter cancels it.
  - **iOS exports once more after the shutdown:** opentelemetry-swift's `BatchSpanProcessor` thread wakes up to 5 s later and sends the spans that
    ended meanwhile. `LazyExporter` therefore drops its exporter on `shutdown()`. Its loggers never check for a shutdown, so `StampLogs` does.
  - **Off is `OtelCore.instance == nil`.** Sessions, native logs on iOS, native network tracing, lifecycle events and both crash handlers ask only that.
    `initialize` keeps answering with an error afterwards, so a JS reload gets the no-op handle.
  - **Crashes:** neither crash handler can be uninstalled. KSCrash's write callback refuses the report; on Android the previous handler gets the crash.
  - **The answer is not stored.** Turning telemetry back on in the same process is #129.
- **Native crashes are `app.crash` log records, sent on the next launch** (#68, #69). `app.crash` is the semantic convention and
  what opentelemetry-android sends. The points below are about iOS; Android follows them.
  - **Upstream does the work:** opentelemetry-swift's `Crash` module (KSCrash) catches, stores and formats. `CrashInstrumentation` renames its
    `device.crash`, sets the severity and passes the record to the log pipeline, which has it on disk before KSCrash deletes the report.
  - **The global logger provider:** the module logs only through opentelemetry-swift's global one, so the core registers one that takes
    crashes, and session events when `SessionInstrumentation` is listed, and drops the rest. It replaces a provider the app registered
    before. Native logs (#60) can build on it.
  - **Its defaults don't fit.** They report a killed app as a crash, hence five monitors instead of all. They cut the report at 25 KB,
    which drops the image UUIDs a backend needs to symbolicate, hence compact images (282 KB became 9 KB) and 100 KB.
  - **Resource:** upstream uses the resource of the launch that reports. The convention wants the one that crashed, so each launch
    adds its start time and resource to `opentelemetry/instrumentation/crashes/launches.json`, and a crash takes the last one that started before it.
    One stored resource is not enough: an app that crashes at every start has several launches' reports waiting.
  - **Session:** upstream hands KSCrash the session later, on a background queue. `CrashInstrumentation` sets it in the config, so a crash right after
    `start` has one too. Without it upstream also gives the crash the time of the next launch.
  - **Fatal JS errors:** React Native raises an `NSException` for them, and while it closes the app another thread sometimes segfaults first.
    So once JS has reported a fatal error, through `flushSync`, nothing writes a crash report until JS starts again (an app can recover by
    reloading). An error raised before the JS SDK started is still reported as a crash.
  - **`diskBuffering` off** means no crash reports, and deletes stored ones: a crash can only be sent if it was stored.
  - **The app's log record processors see a crash on the next launch** (#146), before it is sent, on both platforms. One they drop is deleted then, so
    it stays on disk until that launch. Filtering at the crash was rejected: a C or C++ crash on Android and every crash on iOS has no log
    record yet, and the app's code would run in a dying process. On Android a filter that waited for the main thread kept the app from
    closing in 8 of 10 crashes, and one that threw lost the crash in 10 of 10. On Android a processor that throws on the
    next launch loses that crash only. In Swift it closes the app before KSCrash deletes the report, and would do so on every launch, so
    `CrashLoopGuard` leaves a file (`handling`) while the processors run and skips the stored reports of the launch that finds it.
  - **The package trait:** `Crash` is behind the trait `CrashReporting`. CocoaPods cannot write traits yet, so the core podspec adds
    them to the Pods project. Drop that once [fastlane/Xcodeproj#1049](https://github.com/fastlane/Xcodeproj/pull/1049) is released.
  - **`@_implementationOnly import`:** with a plain import, the adapter pod and the app would need KSCrash's module maps to compile.
  - **PLCrashReporter rejected:** with it 1 or 2 of 8 crashes were lost next to Sentry or Crashlytics (KSCrash: none), it has no message
    for Swift traps and C++ exceptions, and had no commit in 2026. It is smaller: 80 KB of download against 333 KB.
- **iOS app freezes are `device.anr` log records** (#136), reported once the main thread has been stuck for 5 s, while it still is.
  - **Upstream has none yet:** opentelemetry-swift plans it in
    [open-telemetry/opentelemetry-swift#1348](https://github.com/open-telemetry/opentelemetry-swift/issues/1348). `AnrInstrumentation` has
    the same name, event name, attributes and threshold, so that version can replace it. Theirs logs through the global logger provider, which
    drops everything but crashes here, so that has to let `device.anr` through first.
  - **KSCrash does the detection:** its watchdog monitor checks the main thread every 250 ms and tells an observer. It says a hang started at
    250 ms, then updates it, so the 19th update is 5 s. Updates are counted because the clock also runs while iOS suspends the app: an 8 s
    suspension inside a 2 s block looked like 8.9 s, but gave 3 updates.
  - **KSCrash's own hang reports are refused** in the write callback. It writes one for every hang over 250 ms, and an app killed during it
    would be reported as a crash.
  - **Flushed at once,** because a frozen app is often killed next. The log batch alone waits up to 5 s.
  - **Not reported:** freezes in the background, which the user doesn't see, also when iOS started the app there: KSCrash's app state then stays
    `launching`, which counts as visible, so `AppStartInstrumentation.startedInBackground` is asked too. And with a debugger attached, where KSCrash turns the monitor off.
- **Android crashes** (#68) are uncaught JVM exceptions, caught by opentelemetry-android's `crash` instrumentation.
  - **What it leaves out:** the severity, the time and the session, so `CrashInstrumentation` hands it a logger that sets them. It writes from the dying
    process, so session and resource are those of the launch that crashed. Global attributes are left out, as on iOS.
  - **Its own folder,** `opentelemetry/instrumentation/crashes`, read once per start and passed to the log pipeline. In the `logs` folder the dying process
    could send the crash and close before deleting it, which sends it twice, and a crash older than 18 hours would be dropped.
  - **Other crash handlers:** upstream calls the previous handler last, but not when it fails itself. With a full heap it did, and the app
    froze instead of closing. `CrashInstrumentation` wraps it, so the previous handler always runs. The record can still be lost then.
  - **Fatal JS errors:** React Native throws a `JavascriptException` for them, which is left out once JS has reported the error. Other
    exceptions are still reported: an app that handles its fatal errors itself stays open and can crash later.
- **C and C++ crashes on Android** (#135) come from the system's `ApplicationExitInfo`, read on the next launch. There is no signal handler, so
  nothing competes with other crash reporters.
  - **Upstream's `native-crash` rejected:** its record is only `SIGSEGV` and `Native crash signal SIGSEGV (11)`, without a stack, and it deletes the
    crash before it is exported. It would cover Android 8 to 10. Look again when it captures stacks.
  - **Two parts, so upstream can replace one:** `NativeCrashInstrumentation` is an upstream `AndroidInstrumentation` that reads the exits. `Launches` is
    the logger it writes to, which adds the session and the resource. An upstream reader goes in the same place.
  - **`Launches`** stores a log record per session with the resource and the process ID. A crash takes the last one of its process, and is dropped without
    one: it happened before the SDK was installed, before it started, or after `shutdown()`. Matching by time alone would give a crash
    before `start` to the launch before it. The stored record is deleted once the crash is on disk in `logs`, so it is reported once, although Android keeps listing it.
  - **`setProcessStateSummary` rejected** for the session: a process has one, and other SDKs write it.
  - **`epitaph`** decodes the system's report. It is 32 KB without dependencies; Google's documented way adds the protobuf runtime.
  - **The stack** is the crashed thread's, as text that `ndk-stack` reads.
  - **Memory errors the app survives are left out.** Since Android 14, GWP-ASan reports some and lets the app run on. Android lists them as native
    crashes too, and only the description `recoverable_crash` tells them apart.
- **Android app freezes** (#136) are `device.anr` log records, read from the same source on the next launch and matched by the same `Launches`.
  - **Upstream's `anr` rejected:** in a release app it missed a 9 s freeze, sent 3 records for one of 33 s, and reported one while a crash
    dialog was open. It watches the running app, so to replace `AnrInstrumentation` it needs a logger that adds the current session, time and
    severity, as `CrashInstrumentation` has, instead of `Launches`.
  - **Every exit is read, not only `REASON_ANR`:** when the app recovers, Android keeps the stack until the process ends for any other reason. The time
    comes from the stack's header, because the exit can be much later, in another session.
  - **Which freezes:** unanswered input, by the `Subject` line. Android 11 to 13 leave it out of what the app can read. There, every freeze counts except
    those with the description `bg anr`, which is how Android marks an app it closed for a freeze the user couldn't see.
  - **Android 11 writes the time without its offset,** so it is read in the current time zone. If that changed since, the freeze can be lost.
  - **C and C++ crashes are skipped:** on Android 11 such an exit can still carry the stack of an earlier freeze, and reporting it would delete the stored
    launch that the crash needs. That freeze is lost.
  - **Debuggable builds are skipped,** because Android also records a freeze while a debugger holds the main thread.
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
  `telemetry.distro.version` (`telemetry.sdk.*` stays otel-java / opentelemetry-swift's; web has opentelemetry-js's).
  Native adds the platform: `os.type`, `os.name`, `os.version`, `device.manufacturer`, `device.model.identifier`, and
  `android.os.api_level` on Android. No device or installation ID is read or stored, which rules out upstream's
  `AndroidResource` and `DeviceResourceProvider`. iOS always says `iOS`: upstream reads `UIDevice` by blocking on the main
  thread, and we may be on the JS thread holding the init lock.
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
- Returns `{ tracerProvider, meterProvider, loggerProvider, forceFlush(), shutdown() }`, the names OTel JS
  uses on every provider and SDK. On mobile `shutdown` stops the JS providers and then the
  native singleton, which is the consent off (§4.3). The returned providers are the ones registered globally. `forceFlush`
  flushes all three signals (on mobile the JS meter and logger providers, which hand their telemetry to native,
  then native `flush` for spans and all metrics).
- Missing or invalid config logs one error and returns a no-op handle (as browser-sdk does
  with `invalidConfig`); it never throws.
- **Endpoints, one URL per signal (replaces v0's single `exportConfig.url`).** `exportConfig.traces.url` and `exportConfig.metrics.url` (natively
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
  - **Timeout and compression** follow the same precedence, and are what
    [the specification requires](https://opentelemetry.io/docs/specs/otel/protocol/exporter/#configuration-options) next to
    the endpoint and headers. `timeoutMillis` is the name in OTel JS, `timeout` in Java and Swift. `compression` takes the
    specification's `gzip` and `none` as strings in all three: a Swift enum with a `none` case is read as "not set" when the option is optional. Browser
    exporters have no compression.
  - **Metrics are cumulative** unless `metrics.temporalityPreference` says delta (§4.6.4).
  - v0 is unreleased, so the old `exportConfig.url` is replaced, not aliased.
- **Web**: the same call takes exporter options, mirroring `startBrowserSdk`'s option names
  (`serviceName`, `serviceVersion`, `resourceAttributes`,
  `exportConfig: { headers, traces: { url, headers }, metrics: { url, headers } }`,
  `instrumentations`, …).
- **The core knows no feature.** Requests, errors, crashes, freezes, app start and lifecycle events are instrumentations, each in its own
  folder (`src/<feature>`, `instrumentation/` in Kotlin, `ios/Instrumentation`). The JS half is enforced by `.oxlintrc.json`.
  - **Only what the app lists runs** (#157), as in `startBrowserSdk` and in opentelemetry-swift, where each `install()` is called by hand.
    Rejected: a default list, because an array then either adds to it, and removing one needs a second form, or replaces it, and adding
    navigation turns error reporting off.
  - **One list per language.** Native features start before JS exists, so the JS list reaches native only when JS starts it, as names in
    `SeamConfig.instrumentations`. When native was first, JS warns about them, as about every other native setting.
  - **Kotlin** takes opentelemetry-android's `AndroidInstrumentation`. Its `SdkPreconfiguredRumBuilder` was rejected: it gives every
    instrumentation one `OpenTelemetrySdk`, while crashes and freezes log through pipelines of their own, and it installs its own crash flush.
  - **Swift** has our `RNOtelInstrumentation`. Upstream's `Instrumentation` class is only a scope with a logger and a tracer: no install, no
    name, and its module is not a product of the package.
  - **On iOS the crash reporter is installed once,** by whichever of `CrashInstrumentation` and `AnrInstrumentation` comes first, with the
    monitors both need. So the core keeps the list.
  - **Crash storage is deleted** when nothing listed reads it, as a signal's is without its URL. Otherwise it would stay on the device forever.
  - **Instrumentations store log records in `opentelemetry/instrumentation`,** which the core deletes together with `logs`, without knowing which instrumentation wrote them.
  - **App start is native only:** from JS it is too late to measure.
- **`instrumentations` in JS** takes the `Instrumentation` interface of `@opentelemetry/browser-api`, on every platform. The SDK calls
  `enable({tracerProvider, loggerProvider})`, and `disable()` on shutdown, as `startBrowserSdk` does. Ours extend its
  `InstrumentationBase`. `@opentelemetry/instrumentation` was not used: it is the Node contract and brings module-loading hooks.
- **Network URL lists:** `ignoreUrls` and `propagateTraceHeaderCorsUrls`, same names in JS, Kotlin and Swift. Strings that
  match the whole URL, with `*` for any characters: JS, Java and Swift regexes differ. Native resolves them and
  `initialize` returns them to JS. Unset, trace headers go to every URL on mobile and to the own origin on web.
- **`spanLimits` and `logRecordLimits`** are the options of `TracerProvider` and `LoggerProvider`, passed on unchanged. The JS ones apply in
  JS only, so each span, event, link and log crosses the seam with its dropped counts, and native adds no limit of its own. The
  native ones (`SpanLimits` and `LogLimits` of each SDK) apply to what native code records.
  otel-java can't set the count through its log API, so a JS log is handed to the batch processor as `LogRecordData`, like a JS span. Its
  exporters group records by scope instance, so equal scopes share one.
  opentelemetry-swift exports the counts of a span, but has no field for those of an event, a link or a log.
- **`propagators`** takes OpenTelemetry's propagators, with the name and default (Trace Context, Baggage) of `startBrowserSdk`,
  as [the specification asks](https://opentelemetry.io/docs/specs/otel/context/api-propagators/#global-propagators). The core
  registers them, so they are there without the network instrumentation. Native requests send both headers; choosing
  others there takes `ContextPropagators` of each SDK. On iOS the core registers them globally, because `URLSessionInstrumentation` reads the
  global ones; unset, it leaves those alone.
- **Disk buffering** is on by default and has one option, `enabled`, named as in opentelemetry-android's DSL. The limits
  (10 MB per signal, 18 h) are fixed until someone needs others.
- **Native requests on iOS** are traced, once `NetworkInstrumentation` is listed, by upstream's `URLSessionInstrumentation`, which swizzles `URLSession`.
  Requests React Native and Expo make are skipped by a `URLProtocol` property, which is never sent: JS labels every
  `XMLHttpRequest` with `setTrackingName`, and `expo/fetch` sets its own. `<Image>` loads are skipped too, as on Android.
- **Native requests on Android are opt-in per client** (`RNOtel.callFactory(client)` over upstream's `createCallFactory`).
  The clients React Native and Expo own are never traced, so a JS request cannot get a second span: natively an
  `expo/fetch` request looks like any other, so skipping JS requests would need a marker header.
- Option names mirror upstream (`startBrowserSdk`, declarative config schema) wherever
  upstream has a name. Rejected: OTel declarative config YAML (not supported by
  opentelemetry-swift or opentelemetry-android); a build-time baked config file (sugar).
- Native init is our own thin API wrapping the vendor SDKs. The SDK builds the providers, and clients never do, but the extension
  points take the types of opentelemetry-java and opentelemetry-swift (#146), as `RNOtel.tracer`, `meter` and `logger` return them. iOS and Android each declare config in their own language; accepted.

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
  sampler = /* opentelemetry-java Sampler */
  spanProcessors = listOf(/* opentelemetry-java SpanProcessor */)
  logRecordProcessors = { sdkProcessor -> listOf(sdkProcessor) }
  views = listOf(/* InstrumentSelector to View */)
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
  sampler: /* stock sdk-trace Sampler, unchanged */,
  spanProcessors: [/* stock sdk-trace SpanProcessors, unchanged */],
  logRecordProcessors: [/* stock sdk-logs LogRecordProcessors, unchanged */], // or sdkProcessor => [...]
  views: [/* stock sdk-metrics ViewOptions, unchanged */],
});
```

`sampler` runs after `session.sampleRatio` and `traceRatio`, and only for spans they keep, because native reads the same ratios.
`logRecordProcessors` as a function gets our exporting processor, because one processor can't stop the next: to filter, an app
wraps it. `FilteringLogRecordProcessor` is opentelemetry-java-contrib's, which JS lacks, and also forwards `forceFlush` and
`shutdown`.

**The same options in Kotlin and Swift** (#146) have the same names, order and meaning, and cover what native code records. JS records
reach the native exporters directly, so no record passes both.
- **`logRecordProcessors` has only the function form.** In Swift a record is a value, so a processor can change it only by wrapping the next one.
- **Order:** the session and global attributes, the app's processors, the SDK's batch processor. The core also flushes and shuts down its batch
  processor itself, because java-contrib's filter forwards neither. Without that, the queued logs are lost.
  On iOS, where a flush blocks, ours goes first: a slow exporter of the app would otherwise use up the time iOS gives to reach the disk.
- **Android uses java-contrib's `FilteringLogRecordProcessor`.** opentelemetry-swift has none, so `ios/RNOtel` has one of the same name.
- **A crash goes through the same processors.** `ImmediateExport` marks it in the context, so that our processor exports it at once and knows whether it
  was stored: a crash that could not be stored is kept for the next launch. The batch processor can't tell, because its `forceFlush` succeeds
  even when the export failed or the record came too late for it. On iOS KSCrash deletes the report either way.
- **`views`** go to the meter provider unchanged. In opentelemetry-swift a metric that matches no view is lost, a view can't rename a sum, and two
  views with the same aggregation on one metric double its values. The specification says SHOULD for the first two, and the README says how to
  write views that avoid all three. Without views we register one that matches everything. The upstream fix is to use the default only when no
  view matches, `descriptor.name` in the two sum aggregators, and the attribute processor in `MetricDescriptor`'s equality.
- **App start is sampled once.** JS gets the context of the app start before the span exists, so `AppStartInstrumentation` asks the sampler then, without attributes, and
  the span takes that answer. A random sampler would otherwise export children without their parent.
- **Exemplars stay off**, and an exponential histogram needs a Kotlin view: opentelemetry-swift keeps that aggregation internal.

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

### 4.6 Metrics (built, #61)

JS metrics are aggregated in JS by the stock SDK, native ones by the native SDK, and native exports both. Metrics are best
effort next to spans.

#### 4.6.1 Model
```mermaid
flowchart LR
  subgraph mobile["Mobile"]
    jsapp["JS: metrics.getMeter(...)"] --> jsmp["sdk-metrics MeterProvider<br/>PeriodicExportingMetricReader"]
    jsmp -- "handOffMetrics(SeamScopeMetrics[])" --> conv["native core: JS points → MetricData"]
    nat["app native code: RNOtel.meter(...)"] --> nmp["native MeterProvider<br/>PeriodicMetricReader"]
    conv --> nexp["disk, then OtlpHttpMetricExporter<br/>native resource, URL, headers"]
    nmp --> nexp
  end
  subgraph web["Web"]
    jsw["JS: metrics.getMeter(...)"] --> wmp["sdk-metrics MeterProvider"] --> wexp["OTLPMetricExporter (proto)"]
  end
  nexp --> col[("collector /v1/metrics")]
  wexp --> col
```

- **JS never holds** the resource, the URL or the headers, as for spans. `SeamInitResult.metrics` tells it whether native has a
  metrics URL; without one JS builds no meter provider, as with `logs`.
- **No shared instruments.** To increment a native metric from JS, the app calls its own native module, which records on its
  `RNOtel.meter` instrument.
- **No idle traffic.** All three readers skip the export when nothing was ever recorded.
- **A JS export joins the native one on Android and is its own request on iOS.** otel-java merges the JS metrics through a public
  `MetricProducer` (`registerMetricProducer`), which also keeps to its rule that an exporter is never called concurrently.
  opentelemetry-swift's builder takes no producer, so iOS exports the JS ones from its own serial queue. The JS and native timers are
  independent, so an app that records on both sides sends two requests a minute.

#### 4.6.2 Single writer
The metrics data model (Stable) says *"All metric data streams within OTLP MUST have one logical writer"*
([data-model.md#single-writer](https://github.com/open-telemetry/opentelemetry-specification/blob/4e01937ed7d734e5f4feb8ffba89f1b6b960ab59/specification/metrics/data-model.md#single-writer)).
A stream is a resource, scope, metric name and attributes.
- **JS and native** share a resource, so the same name in the same meter from both is two writers. Documented, not detected.
- **Several JS runtimes** each build their own `MeterProvider`, so the same instrument in two of them is two writers. Rare.
- **A fleet** is many writers: installs differ at most by model and OS version. Measured with Prometheus 3.17.0 (OTLP receiver): two devices with
  totals of 600 and 18 read back as 18, and as 618 once each had its own `service.instance.id`. Such an id makes one series
  per launch, so it is not added by default; the README explains the choice.
- **`session.id` and global attributes are not added** to metrics: each new value would start another series.

#### 4.6.3 What crosses the seam
One synchronous `handOffMetrics` call per JS export (every 60 s, on `forceFlush`, on background), with the contract of
`handOff`: it returns at once and never throws. Nothing crosses per measurement. `isLong` comes from the instrument's `valueType`,
so a JS integer counter exports as `asInt`. Sums, gauges and explicit-bucket histograms cross;
`toSeamMetrics` leaves exponential histograms out (#62).

#### 4.6.4 Settings
| Setting | Choice | Why |
|---|---|---|
| Temporality | cumulative; `metrics.temporalityPreference` takes each SDK's own `AggregationTemporality`, and delta means upstream's delta preference (up-down counters stay cumulative, and on iOS native observable counters too: opentelemetry-swift's `AsynchronousMetricStorage` exports their total as if it were a delta) | The option [the specification requires](https://opentelemetry.io/docs/specs/otel/metrics/sdk_exporters/otlp/). The name is OTel JS's. `initialize` returns it, so JS and native agree. |
| Default aggregation | no option of its own | A view with an instrument type sets it, in JS, Kotlin and Swift. |
| Export interval | 60 s, not configurable | The default of `sdk-metrics` and otel-java. opentelemetry-swift's builder defaults to 1 s, so iOS sets it. Test mode: 120 s. |
| Background, mobile | JS: an `AppState` `'background'` listener flushes the reader. Native: the existing background flush includes metrics | JS is best effort: iOS can suspend the JS thread before the listener runs. |
| Background, web | flushed on `visibilitychange` to hidden | The stock browser span and log processors do the same; the metric reader does not. |
| Disk | stored first, in `metrics` next to `spans` and `logs`, with the same limits | A total or a delta sent late is still correct. With buffering off, a failed export is not retried: the next one has the same totals, but a delta is lost. |
| Exemplars | off on every platform | opentelemetry-swift defaults to one on every point; JS has none. |
| Views | JS `views`, passed to the `MeterProvider` unchanged; none for `RNOtel.meter` | A view belongs to one `MeterProvider`, and native has its own. |
| Cardinality limit | SDK default; in JS, a view can set its own | §10. |

Native public API, next to `RNOtel.tracer` and with the same no-op rule: `RNOtel.meter(name, version?)` returns otel-java's `Meter` and
opentelemetry-swift's `any Meter`, which app code uses without casts.

#### 4.6.5 Upstream details we depend on
- **opentelemetry-swift is pinned to a revision,** `e9d1d6a9` on `main`. In 3.0.0, the latest release, the constructors of metric
  data are `internal`, so JS points could not become `MetricData`; that commit
  ([#1305](https://github.com/open-telemetry/opentelemetry-swift/pull/1305)) makes them public. It replaces the fork this section used to
  propose. **Move to the first release that has it before publishing.**
- **opentelemetry-swift drops every measurement without a registered view:** it builds its default views and never uses them. We register
  one that matches every instrument, as its own examples do.
- **otel-java's reader measures itself** and would add `otel.sdk.metric_reader.collection.duration` to every export, one request a minute
  even in an app that records nothing. `setInternalTelemetryVersion(LEGACY)` turns that off.
- **A histogram otel-java rejects** (JS keeps duplicate bucket boundaries) drops only that metric.
- **Two upstream bugs we document and don't patch:** on iOS, native observable instruments that record an `Int` export 0
  (`ObservableMeasurement.record(value: Int)` stores a double that the long aggregator never reads). On Android,
  `opentelemetry-disk-buffering` drops a histogram's `min` or `max` when it is 0 (`MetricDataMapper` tests `min > 0`).
- **One `InstrumentationScopeInfo` per scope** on Android: its encoder groups by instance.
- **The export URL is excluded from request tracing** on iOS, like the other signals', or each export would create a span.

#### 4.6.6 Lifecycle and failures
- **Before `startReactNativeSdk`,** `metrics.getMeter()` returns a no-op meter for good: `@opentelemetry/api` has no proxy meter provider,
  unlike tracing. `RNOtel.meter` before `RNOtel.start` is a no-op too. Documented.
- **JS reload:** points since the last export are lost, and the JS totals restart with a new start time, which the data model treats
  as a reset. Native metrics are unaffected.
- **Kill:** what was not yet exported is lost, up to 60 s.
- **`shutdown()`** sends the last totals, then stops JS and native metrics (§4.3).

#### 4.6.7 Rejected
- **JS exports metrics itself on mobile.** It needs native's resource and headers in JS, runs on `fetch`, which iOS can suspend, and
  bundles a second exporter.
- **Every JS measurement is a native call.** It survives reloads, but costs a JSI call per measurement, and observable instruments would
  need calls from native to JS.
- **iOS conversion through `MetricData`'s `Codable` decoder.** It works on 2.6.0, but builds SDK objects from JSON with undocumented keys.
- **A fork of opentelemetry-swift** with public constructors: upstream has them now.

### 4.7 App lifecycle

A start has parts that are the same in every app and an end that only the app knows. The SDK records the first and gives the app what it
needs to measure the second.

| Part of a start | Covered by | Written by |
|---|---|---|
| native boot: process start, native startup code, native UI | `app.start` with its phases (iOS), `AppStart` (Android) | upstream, automatic |
| React Native boot: JS engine created, bundle loaded | no span | |
| JS bundle: top-level code run once | `js.bundle` | `markAppReady()`, from `performance.rnStartupTiming` |
| first render and layout of the first screen | no span | |
| all of the above | `app.ready` | the app, by calling `markAppReady()` |

- **Native spans are upstream's.** `MincoreLaunchInstrumentation` (opentelemetry-swift) and `ActivityLifecycleInstrumentation`
  (opentelemetry-android 1.9.0-alpha), with their names and labels. They end when the native side is up: at the first native frame on iOS, when
  the activity has resumed on Android. With 1 s of extra JS both ended about 1 s before React content (release builds,
  5 cold launches each), and neither end can be configured. Ending them at React content ourselves was rejected: when an app is
  started depends on its navigation library and its data, so the app decides.
- **Labels differ per platform and stay as upstream has them.** Android: every new process is `cold`, a return from the background is
  `hot`. iOS: a new process is `cold` only when its code had to be read from disk, else `warm`; a return is an `app.resume` span.
- **Only a native init records them.** Started from JS, or late in native code, the activity has already resumed, and upstream's Android timer would report a
  start that ends when the app leaves the screen.
- **`markAppReady()`** is a function, not a hook or component: it also works after an `await` and outside React. The first call after
  the SDK started counts. Native keeps that flag, so a JS reload doesn't record the same start again.
  Sentry's `appLoaded()` has the same shape.
- **`js.bundle` needs a workaround on Android.** React Native 0.88 queues its bundle times until `reactnativejni_common` is marked as loaded, which happens
  when the first native map or array is created, and sends the queue only with the next marker. In a CLI app that can be after the bundle has run, so the
  times are lost. Our `ReactPackage` creates a map when React Native reads its packages, always before the bundle. The upstream fix is to send the queue in
  `ReactNativeJniCommonSoLoader.staticInit()`. With `inlineRequires` (the CLI default, off in Expo), modules load during the first render, after `js.bundle`.
- **`getAppStart()`** is for spans of the app's own. It returns `{startTime, context}`: when the process started, and the native start span as a parent.
  iOS creates that span only at the first frame, which can be after React's first layout, so the lifecycle spans have their own tracer provider whose
  first trace and span ID are known up front. It returns `undefined` when nobody waited for the whole start: the app has been in the background since, the process
  was started there, or the start is more than 60 s ago (upstream's own limit). Android decides by the importance of the process at init, iOS by
  upstream's own flag. Upstream's Android timer has no such check, so we give it a no-op tracer for that first start.
- **Prewarmed launches (iOS)** start before the user opens the app. Upstream times them from the first app code, and `startTime` uses the same
  time from its `AppLaunchEnvironment` module. The simulator can't produce a prewarmed launch, so this is untested.
- **iOS global provider.** The Swift instrumentation takes its tracer from `OpenTelemetry.instance`, so the SDK registers itself there unless the app
  already registered a provider. If the app replaces it later, `getAppStart()` gives no parent.
- **Activity spans are dropped (Android).** Upstream also records `Created`, `Paused`, `Stopped` and more per activity. Most React Native apps have one
  activity, so they repeat the lifecycle events. Once a library opens a second one, upstream names a return `Restarted`, so it is dropped too. `setTracerCustomizer` keeps only `AppStart`.
- **Foreground and background** are `device.app.lifecycle` log events with `android.app.state` or `ios.app.state`, as semconv defines them.
  Neither upstream SDK emits them, so `LifecycleInstrumentation` does, with the session and global attributes. It sends the first `foreground` too, and only changes.
  iOS flushes at `didEnterBackground` as well as `willResignActive`; before that the `background` event stayed behind in 4 of 5 launches.
- **Sessions** are `session.start` and `session.end` log events (#158), as semconv defines them. On Android and iOS upstream's own emitters send them:
  `SessionManager` is upstream's `SessionPublisher`, and on iOS upstream's `SessionManager` already owned the session. No JS or web package of upstream's
  has one, so web has its own.
  - **A record that has a `session.id` keeps it** and gets no session attributes, or `session.end` would get `session.previous_id` of the new session.
  - **A process that dies sends no `session.end`,** on any platform. A later one would have the new launch's resource and attributes.
  - **On web, tabs share a session.** A tab whose own copy is over reads the stored one first, or it would end a session that another tab still uses.

### 4.8 Logs (built, #60)

The public API is OpenTelemetry's own: `logs.getLogger()` in JS, registered with `logs.setGlobalLoggerProvider`, and
`RNOtel.logger(name, version?)` in native code, with the no-op rule of `RNOtel.tracer` and `RNOtel.meter`. Records take the
pipeline errors already use (§4.3): one `handOffLogs` call per record on mobile, `OTLPLogExporter` on web. Sampling doesn't apply.

- **`body` crosses as an `AnyMap`** with one key, `value`. The data model says a body MUST support AnyValue, so objects and nested
  arrays cross too, as far as JSON holds them: the round trip in `toSeamLog` drops `undefined`, which Nitro rejects. opentelemetry-swift
  has no null, so iOS drops it. Attributes stay `AttrValue`, as on spans. As an `AttrValue` it would also make
  Nitro generate a second, identical variant type.
- **`severityText` crosses as the app set it.** opentelemetry-swift has no field for it and writes the name of the number instead.
- **Stamping.** Every record gets `session.id` and the global attributes, and the record's own attributes win. JS records are
  stamped in JS only, like JS spans: Android sends them through a logger provider without the stamp, and iOS hands JS records to
  the batch processor behind `StampLogs`. opentelemetry-swift gives each processor its own copy of a record, so `StampLogs`
  has to wrap the next processor instead of standing before it in the list.
- **Times are upstream's.** otel-java leaves `timeUnixNano` empty unless the app sets it, which the data model allows, and backends
  then read `observedTimeUnixNano`. JS and Swift fill in both.

### 4.9 Workarounds to replace later

Each one is a single class or method with one place that uses it, so it can be replaced without touching the rest. The tests describe what the
app gets, not how, so they stay and prove the replacement.

| Workaround | Why it is needed | Replace it when | How | Tests |
| --- | --- | --- | --- | --- |
| `CrashLoopGuard` (iOS) | KSCrash deletes a report only after our processors ran, and Swift can't catch a trap | reports are deleted before they are handed over | delete the file and pass the log pipeline to `CrashProcessor` directly | `crash-ios-poison` |
| `ImmediateExport` (Android) | `BatchLogRecordProcessor.forceFlush` succeeds even when the export failed; the specification says it [SHOULD report that](https://opentelemetry.io/docs/specs/otel/logs/sdk/#forceflush-1) | it returns the real result | inside `ImmediateExport.kt`: delete `Delivery`, hand every record to the batch processor and return its `forceFlush`. Rebuilding the record stays | `crash-android-cpp` |
| `ReservedDecision` (`AppStartInstrumentation`, Android and iOS) | not an upstream bug: JS needs the context of the app start span before upstream creates that span | upstream creates it at launch | delete the class and use the context of that span | `app-start-cold`, `app-start-cold-ios` with a sampler that reads attributes |
| Second flush and shutdown of the batch processor (`LogPipeline`, Android and iOS) | the SDK flushes and shuts down every processor it knows, but java-contrib's `FilteringLogRecordProcessor` does not pass either on to the one it wraps | it forwards both. On iOS also the order matters: ours goes first | drop `batch` from both methods | `native-settings` on Android; none for the order on iOS |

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
also starts a Logs SDK, exports JSON
(loses NaN), and returns no `tracerProvider`/`forceFlush` for our handle. The resource is
upstream's `defaultResource()` (`telemetry.sdk.*`) + `resourceAttributes` + `service.*` + `telemetry.distro.*`. `start`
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
- **One scenario per guarantee, named after it.** `tests/scenarios/nest-after-await.ts`
  pairs with `tests/expected/nest-after-await.otlp.json`. The file name is the
  guarantee's ID; no separate registry or coverage check.
- Expected files are the exact **OTLP/JSON** payload (OTLP's JSON encoding: hex trace/span
  IDs, not the generic protobuf JSON base64 mapping). Plain equality; valid OTLP that can be
  POSTed to a collector or viewed in Jaeger as-is. **One file per scenario for every platform**
  (JS, web, Android, iOS): OTLP is standardized and every platform must report the same.
  Prior art: Collector goldens, upstream test hooks (§12 P17–P19).
- **Spec first:** the expected file is written (agent drafts, human reviews) before the code
  that makes it pass. With explicit timestamps and sequential IDs, exact values are
  predictable. `VERIFY_UPDATE=1 bun run test` writes actual output as a draft to review.
- Determinism in **test mode**, enabled by a **build flag** in the example/test apps, never a
  public runtime switch. JS: `process.env.OTEL_TEST_MODE` inlined at bundle
  time; native: Gradle property `otelTestMode` / `OTEL_TEST_MODE=1` at `pod install`. Same
  flag for the bare and Expo apps; no test fields in the public API or the seam config:
  - **explicit timestamps**: v0 scenarios create all spans themselves, so they pass
    `startTime` / `end(t)` explicitly (JS and native), in whole microseconds. iOS cannot
    represent them exactly: opentelemetry-swift exports `Date`, a ~238–256 ns grid, so iOS times
    are compared within 256 ns (measured floor in tests/REFERENCE.md). Clock stubs (Java `setClock`/`TestClock` in test source sets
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
  tests/REFERENCE.md). iOS never writes the shared file.

A scenario and its expected file, roughly:

```ts
// tests/scenarios/nest-after-await.ts (illustrative)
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
// tests/expected/nest-after-await.otlp.json (excerpt)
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
  expected: tests/expected/nest-after-await.otlp.json
  actual:   tests/artifacts/nest-after-await.android.otlp.json
  scenario: tests/scenarios/nest-after-await.ts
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
  // tests/e2e/nest-after-await.e2e.ts (illustrative)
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
  sc["Scenarios<br/>(tests/scenarios)"] --> js["JS: Jest (Node)"]
  sc --> e2e["e2e: iOS / Android / web<br/>(every PR)"]
  js --> fc
  e2e --> fc
  fc[("Fake collector<br/>OTLP → OTLP/JSON")] --> cmp{"exact compare<br/>(one file, all platforms)"}
  exp[("tests/expected<br/>(CODEOWNERS)")] --> cmp
  cmp --> out["structured diff<br/>+ tests/artifacts"]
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
1. One command: `bun run check` starts the fake collector, runs the layers, compares every
   scenario, prints one report. Identical locally and in CI.
2. Hermetic and deterministic: no network, device or Docker in the fast loop (stages 1–2
   of 9.4). `bun run check` runs stages 1–2; `bun run e2e` adds stage 3 locally.
3. Failures print minimal structured diffs (scenario, span, field, expected vs actual, file
   paths); raw payloads saved to `tests/artifacts/`.
4. `bun run check` runs every scenario, so earlier guarantees keep passing. A scenario not
   built yet is marked pending (`test.todo`).
5. **Protection:** `tests/` is behind `CODEOWNERS`, so an expected file can't be edited to
   make a test pass without the author's review.
6. The Nitro spec can't import vendor types (anti-goal, section 2): it is TypeScript, so
   `tsc` fails on any `io.opentelemetry.*` import; no separate check.
7. `tests/README.md` explains layers and failure meanings; `CLAUDE.md` points to it.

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
| `bun run check --changed` | the full run gets slow |
| Merge queue re-running the matrix | PRs land concurrently often enough that combined changes break `main` |
| Release gate on real telemetry (a dogfood app reporting through the SDK) | a real app uses the SDK |
| `unstable_preserveAsync` device build | a Hermes release ships commit `a9d054c8c9` |

### 9.6 Metrics verification
Verify our code (the hand-off, the points → `MetricData` conversion, the wiring, the background hooks), not upstream
aggregation or encoding.

- **Same file:** metrics are in the scenario's one `<name>.otlp.json`, under `resourceMetrics`, as logs are. A file without them means
  that no metrics may be exported, so every trace scenario also checks for stray metrics.
- **Normalizer:** metrics are sorted by name and points by attributes; times become `now`, because no SDK here lets us set them on every
  platform. A cumulative total is exported again on every flush, so of one series (same attributes and start time) only the latest
  export is kept.
- **Determinism:** test mode exports every 120 s, so only flushes export.
- **Runners:** e2e only for the conversion, which is native code. Jest covers the JS wiring: config, no-op without a URL, background
  and page-hidden flush.

| Scenario | Guarantee | Targets |
|---|---|---|
| `metrics-js` | every kind of JS instrument, integer and decimal, with unit, description, attributes, bucket advice and scope version | android, ios, web |
| `metrics-native` | a native and a JS counter with one name, under one resource, each in its own scope | android, ios |
| `metrics-off` | without a metrics URL nothing is exported and nothing fails | android-bare, ios-bare, web |
| `export-headers` (extended) | a metrics request carries the shared and its own headers, a trace request only the shared one | android, ios, web |
| `background-flush` (extended) | a native counter is exported on background without `forceFlush()` | android, ios |
| `disk-offline-relaunch` (extended) | a JS and a native counter recorded offline arrive after a relaunch, with their own resource | android, ios |
| `disk-buffering-off` (extended) | nothing is stored when buffering is off, and what was stored is deleted | android-bare, ios-bare |
| `network-export-not-traced` (extended) | a metrics export creates no span | android, ios, web |

Not covered end to end: the JS `AppState` flush, and totals lost on a JS reload.

## 10. v1 backlog
- Spikes (done): Nitro call cost on Android, Kotlin vs C++ HybridObject (#35); context patch overhead on a low-end Android
  device (#36). The patch adds ~0.2–0.3 µs per intercepted call on both an M-series Mac and a 1-core Android emulator
  (release+Hermes); installing it is 8 µs, the ~30 ms cold cost is OTel module evaluation, not the patch. Nothing changed.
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
  (built, #40: 4.7), render (Profiler + links), long tasks.
- React API (built, #43): none of our own. `withActiveSpan` from `@opentelemetry/api/experimental` ends spans and records
  errors, so a `trace()` helper would only rename it. `@opentelemetry/api` is a peer dependency, because an app with its own newer
  copy records nothing. Hooks and `'use trace'`, which needs a Babel plugin, moved to #114.
- Sessions (`session.id` read per span or on change — native rotates it), sampling
  (done: 4.3), propagation targets and
  ignored URLs (done for JS requests: 4.4), consent switch (done: 4.3), global attributes
  (incl. pushing `app.screen.name` to native), runtime export headers, diagnostics level,
  span limits (done for JS: 4.4), disk buffering (done: 4.3).
- Cross-platform data-shaping specs modelled on Collector processors: `attributes`,
  `filter`, `redaction` (data, not code; JS `SpanProcessor` + exporter wrapper on web, native
  exporter wrapper on mobile so it covers JS and native spans).
- Opt-in "swap" Babel plugin for apps that can't downlevel async.
- Links from interval ticks to the context that registered them; webpack helper.
- Native in-memory exporter readable from JS for app teams' tests.
- Expo config plugin (optional, thin, for native-first init), crashes (done: 4.3), app freezes (done: 4.3), logs beyond errors (done: 4.8).
- Metrics (built, §4.6), follow-ups in #62: exponential histograms on mobile, native views and
  exemplars, a configurable export interval and cardinality limit.
- Native → JS callbacks (avoided in v0 because of Nitro reload hazards).

## 11. Research and evidence
- Context spike (Node + real Hermes 260318099.0.7): the runtime patch passed all scenarios
  except captured `then` (lost parent) and **batching (wrong parent — see 6.2)**; overhead
  ~0.15–0.3 µs per await on an M-series Mac. The naive await plugin gave wrong parents
  (ROOT work seen as an interaction). Native `await` on current Hermes still calls a patched
  `then`; Hermes main commit `a9d054c8c9` will change that.
- Context patch on Android (emulator, 1 core, 2 GB, Android 16, release+Hermes, #36): the same
  ~0.2–0.3 µs held — +275 ns per awaited continuation under an active context (423 → 698 ns,
  1.65× over the unpatched baseline), +200 ns on the root fast path, +274–324 ns per timer
  schedule, +930 ns per `queueMicrotask` (worst ratio, <1 µs absolute). A press shape is
  dominated by ~16.6 ms `setTimeout` latency there and the patch adds <0.1%. `installContextPatch`
  itself is 8 µs warm. An arm64 emulator on an M4 Pro cannot slow the CPU, so these absolute ns
  are the fast end of the range; the ratios are engine-level and stable, the absolute numbers
  scale with single-core slowness.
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
