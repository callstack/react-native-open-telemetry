# tests

A unit test sits next to the file it tests (`<file>.test.ts`). Tests of the whole SDK are here: `scenarios/` (what the SDK
does), `expected/` (what it exports), `scenarios.test.ts` (runs them in Jest), `e2e/` (runs them on devices and web),
`harness/` (fake collector and comparison) and `package.test.ts` (what npm publishes).

`bun run check` runs typecheck, lint, the codegen check and the Jest tests. The device tests (`e2e`) run release builds
of the example apps in test mode, so build and test together:

```sh
bun run e2e:android-bare   # or e2e:web, e2e:android-expo, e2e:ios-bare, e2e:ios-expo
bun run e2e                # web, android-bare and ios-bare side by side
```

It rebuilds `lib/` and the app (`build:e2e:*` in the app's `package.json`, which CI runs too), then runs
`bunx e2e run --target <target>`. That command on its own tests the last build. The `e2e:*` scripts (macOS) wait for e2e runs in other worktrees, because port 4318 is shared.

Web needs a Playwright Chromium once (`bunx e2e-web install chromium`); the runner exports and serves the Expo app itself
(below). The Expo app (`example-expo/`) is CNG: `android/` and `ios/` are generated, not committed.

The Kotlin and Swift cores have no host-side test runs: the `e2e` stage runs every scenario on Android and iOS
through the real seam and native core and compares against the scenario's one `<name>.otlp.json`.

**One expected file per scenario.** JS, web, Android and iOS report the same OTLP, so each scenario has one
`tests/expected/<name>.otlp.json`. iOS differs only by two opentelemetry-swift 3.0 gaps, which the compare step
(`iosView` in `harness/compare.ts`) accepts on `ios` and nowhere else:
- **Times:** opentelemetry-swift keeps times as `Date` and exports `UInt64(timeIntervalSince1970 * 1e9)`, so
  whole-µs seam times come back rounded to a ~238–256 ns grid, either way (measured once over `at(0…10_000)` and
  `at(1_000_000_000)`: max |error| 240 ns, 314 of 10 002 exact). iOS times may be off by up to 256 ns.
- **Fields its OTLP encoder (`SpanAdapter`) never writes:** span `flags` (257), span `traceState`, link `flags`, link
  `traceState`, and the scope `schemaUrl` on `ScopeSpans`. The core passes them all into `SpanData`; the exporter drops
  them. Accepted for v0 (no encoder reimplementation); `rich-span` exercises all of them.
iOS never writes the shared file (`VERIFY_UPDATE`, draft): its rounded times are not the reference.

**iOS `TRACEPARENT` (upstream caveat).** opentelemetry-swift reads a `TRACEPARENT` environment variable at provider
construction and makes it the parent of every root span, even with `setNoParent()`. Apps only see it when launched with
it (Xcode scheme, `SIMCTL_CHILD_TRACEPARENT`).

`tests/e2e/scenarios.e2e.ts` runs one test per scenario with runner `e2e`, not `pending`, on each target it lists,
except the `ownTest` scenarios, which have their own e2e test. Each test cold-starts the app and scrolls to the scenario's button, so the list may be
longer than the screen; starting a scenario scrolls back to the top, where its status and press targets are. e2e is compare-only;
On web, `forceFlush` latency follows the OTLP exporter's own retries (about 10 s worst case), not a native flush timeout; `collector-down` allows 10 s there.

`VERIFY_E2E_DRAFT=1` writes a **missing** `<name>.otlp.json` from the run (never from iOS) and still fails the test
("drafted …, review it"); existing files are never overwritten. Draft runs have no retries, so a drafting run always ends red.
Every target compares to the same file: the bare app inits native
first (`RNOtel.start` in `MainApplication` / `AppDelegate`), the Expo app inits from JS (below), and ScenariosScreen
exports through `startReactNativeSdk` and the Kotlin or Swift core. One file for both apps is the proof that
the two init paths are equivalent. A scenario that only one app can run names targets (`android-bare`) instead of
platforms in `targets`.

**Fixtures.** `e2e/fixtures.ts` extends one `test` for every target, typed from `e2e.config.ts`: `device` is undefined on web and `browser` on
mobile. A test for one kind passes `platforms` (`MOBILE`). Titles must be unique, so the web copy of a mobile test is `web › <title>`.

**TestNative.** `cross-*` scenarios call `ctx.native`, the example-only Nitro HybridObject in
`example/modules/test-native/` (own `nitro.json`, podspec, `build.gradle`; autolinked through
`example/react-native.config.js`). It uses only the public `RNOtel` helpers. After editing its spec, regenerate with
`bun run codegen` in that directory (the patched root nitrogen) and commit `nitrogen/generated`.

**iOS pods.** An app's Swift `AppDelegate` cannot `import ReactNativeOpenTelemetry`: the Nitro pod is built with
C++ interop and the app is not (`'functional' file not found` while building `NitroModules`). So
iOS ships two pods: `ReactNativeOpenTelemetryCore` (pure Swift: `ios/Core` + the public `RNOtel` in `ios/RNOtel`) and
the Nitro adapter `ReactNativeOpenTelemetry` (`ios/Adapter`), which depends on it and reaches the core's `package`
declarations through one `-package-name`. Autolinking links only the adapter, so the app's Podfile adds
`pod 'ReactNativeOpenTelemetryCore', :path => '<package dir>'`. Both linkages build: the default static libraries
(CI) and `USE_FRAMEWORKS=static` (checked locally, not a CI job: e2e `ios-bare` 18/18 on that build).

**`performance.timeOrigin` on Hermes.** Defined on both platforms (RN 0.88.1 release, Hermes),
checked with a one-off `console.log` of `timeOrigin`, `performance.now()` and `Date.now()` at app start:
Android `timeOrigin + now()` = `Date.now()` within 1 ms; **iOS simulator `timeOrigin + now()` was ~23.9 h behind
`Date.now()`** (the monotonic clock under `now()` stopped while the host slept; `timeOrigin` stayed at simulator boot).
sdk-trace 3.1 is unaffected: each span recomputes `_performanceOffset = Date.now() - (now() + timeOrigin)` at start,
so explicit times, default times and `addEvent(name, perfNumber)` stay correct. Known limit: anything that turns
`performance.now()` values into wall-clock with `timeOrigin` alone (e.g. `@opentelemetry/core` `hrTime()` without
an argument) can be off by that skew on iOS.

One fake collector serves every target of a run on port 4318; the app reaches it at `10.0.2.2` (Android emulator) or `localhost` (iOS simulator).
It is a [service](https://e2e.com/docs/services) in `e2e.config.ts`, so the runner starts and stops it and tests call its functions. It keeps one scenario per platform and
tells platforms apart by `telemetry.sdk.language` in the resource. Every target therefore gets one worker; `--workers 3` runs three platforms side by side. Never run two targets of
one platform with it: they share the scenario and the device.

## CI

- **iOS builds on `xcode-27` (Xcode 27.1) and runs on `macos-15` (iOS 26.2).** Xcode 26.3, the newest on `macos-15`,
  cannot compile the apps, and a booted simulator overloads the 3-core `macos-26` and `xcode-27` runners
  ([actions/runner-images#15553](https://github.com/actions/runner-images/issues/15553)).
- **Infrastructure or test failure:** see the result table in [AGENTS.md](../AGENTS.md#checks).
- **Caches** are written on `main` only and read by every pull request.

## Network

`src/sdk/network.ts` (and `errors.web.ts`) uses `@opentelemetry/browser-instrumentation`, which reads `document` and `location` without a
guard and so throws on Hermes. `patches/` adds the guards, and `bun run bundle:browser-instrumentation` (part of `prepare`) inlines the
patched package into `lib/module/sdk/network.js` and `errors.web.js`. It is a dev dependency for that reason: a consumer's package manager
would install the unpatched one. Drop the patch and the bundling, and make it a dependency, once upstream has the guards.

- **HTTP client spans** have real times and a host that depends on the platform, so `harness/normalize.ts` pins their
  times and host. It also merges the `/xhr` and `/fetch` scopes: bare React Native `fetch` runs on `XMLHttpRequest`.
- **`traceparent`:** the collector's `POST /echo` returns the one it received. On web the harness routes the page's own
  `/echo` to it, because `traceparent` goes to the same origin only.
- **URL lists:** every app ignores `*/echo?ignored`. `network-propagation-target` launches the bare apps with one native
  target, so the other scenarios run on the native default (every URL); the Expo app sets the same target in JS. The
  `network-native*` scenarios repeat them for requests made by TestNative.
- **Native requests on iOS** come from opentelemetry-swift's `URLSessionInstrumentation`, whose scope and optional attributes differ
  from OkHttp's. `iosView` maps one to the other. React Native's and Expo's own requests are skipped by the `URLProtocol`
  properties they carry: `trackingName` (set from `src/sdk/network.ts` for `XMLHttpRequest`, by React Native for images) and
  Expo's `shouldFollowRedirects`. Those are internals; `network-no-double-span` fails when they change.

## Errors

Metrics are in the same file, under `resourceMetrics`. `harness/normalize.ts` pins their times and, because a total is exported
again on every flush, keeps only the latest export of each series. For the same reason the
harness closes the app after the last test: left open, it would keep exporting to the next target's run on port 4318. The raw headers of each request are in
`artifacts/raw/<scenario>.<platform>/<n>.<signal>.headers.json`.

Log records are compared like spans. `harness/normalize.ts` pins their times and stack traces, and `iosView` accepts the
`severityText` that opentelemetry-swift always writes.

- **Fatal errors close the release app**, so `errors.e2e.ts` waits for the record instead of `scenario-done`. Test mode has
  no timed export: only the blocking `flushSync` before the crash can deliver it. Checked in release builds: with no
  flush 0 of 5 arrive on both platforms, and with a flush nobody waits for, 0 of 5 on iOS.
- **Render errors skip `ErrorUtils`** in React Native 0.88 (`onUncaughtError` calls `ExceptionsManager` directly), so
  `src/sdk/errors.ts` wraps both.
- **Web has its own files** (`*-web`): upstream's instrumentation has another scope, reports everything as ERROR, and the
  browser's rejection event carries no trace context.
- `js-error-uncaught` also runs with each sampling ratio at 0, against the same file.
- On Android and iOS each crash test waits until the app has exited. Stopping it between the server's answer and the deletion from
  disk sends the error again on the next launch, into the next test. An app that crashes by itself waits for the deletion.

## Disk buffering

`disk-buffering.e2e.ts` keeps the collector refusing with 503 until the app has been relaunched, so only the new process can
deliver. A crash or a relaunch while refusing stands for "offline".

- `disk-offline-relaunch` rotates the session first and relaunches the bare apps with another `service.version`: the new
  process has session `0c…01` and version 2, so the file proves that stored items keep their own session and resource.
- `disk-fatal-error-offline` compares with `js-error-uncaught`'s file, so it also fails when the error is reported as a crash too.
- `disk-buffering-off` turns buffering off for the first launch only, so anything it had stored would be sent by the second.
- `disk-buffering-turned-off` compares with the same file: whatever the launch with buffering off sent or left behind fails it.
  `-without-export` gives that launch an invalid url, so telemetry is off and the buffers still have to go.
  The app crashes before that launch, so a crash report that survives it fails too.
- `disk-write-failure` (iOS) makes the buffer folders read-only, which stands for a full disk, and compares with
  `js-rejection-unhandled`'s file. A disk image that was really full was checked once on macOS, also with an empty file left behind.
- `disk-size-limit` stores five 3.2 MB batches offline: 9.2 MB before the fourth evicts nothing, 12.2 MB before the fifth evicts the
  first. The bulk is in the stack trace, which `normalize.ts` pins.
- Checked by breaking the change: without the buffer (and with opentelemetry-swift's own HTTP client) both offline tests fail on both
  platforms and `disk-rejected-batch` fails on iOS; with the switch ignored `disk-buffering-off` fails on both; with every error
  status retried `disk-rejected-batch` fails on Android. On the code before the three checks above, `disk-buffering-turned-off` fails on
  both platforms, `disk-write-failure` on iOS and `disk-size-limit` on Android.

## Native crashes

`crashes.e2e.ts` crashes the app through TestNative, relaunches it (the bare app as another `service.version`), waits for the record,
then relaunches once more. The expected files prove five things (the last only on iOS):

- the session is `0c…02` (on Android the test sends the app to the background first): the relaunched process gives `0c…01` to its own session, so the crash kept the other one;
- the resource has no version 2, so it is the one of the launch that crashed;
- there is one record: the last relaunch kills a running app, which is not a crash;
- each kind of crash has its own type and message: a JVM exception (`crash-android-next-launch`), an `NSException` (`crash-ios-next-launch`), a Mach exception (`crash-ios-mach`) and a
  signal (`crash-ios-signal`). TestNative passes a fixed file and line, because the message contains them;
- the report was not cut: `normalize.ts` pins it to `stack with binary images` only when it lists the image of `UIKitCore`. The main
  thread is always in it, and it comes after the app's images: upstream's default size limit and image list cut it off.

`crash-ios-at-launch` (bare) crashes version 1, then version 2 on the line after `RNOtel.start`, before anything was sent. Each record must
have its own session and version. It passes without the session in KSCrash's config, because `start` takes longer than upstream's
queue. Checked once with an `abort()` right after KSCrash's install: without it the record has no session.

On Android:

- Before the last relaunch the test waits until the app has deleted what it sent. Killed between the server's answer and the deletion, it
  sends the crash again: with the answer delayed by 600 ms the test failed without this wait.
- `crash-android-next-launch` renames the stored crash to 1970 before the relaunch, so it fails when crashes expire like other batches.
  This needs an emulator with `su` (a `google_apis` image). Battery, heap and storage values are pinned to `measured`.
- `crash-android-unreportable` throws an exception whose message cannot be read, so upstream's handler fails. The app must still close: if
  the previous handler is not called, it freezes. A full heap does the same, but not every time.
- `crash-android-after-js-error` handles a fatal JS error in the app's own `ErrorUtils` handler, then crashes natively. Both are reported.
- TestNative crashes one second after the tap, because the e2e tool fails a tap that closes the app at once.
- Checked once in a release build with R8: a crash on another thread, a stack overflow and a failed 2 GB allocation are reported, and
  with Sentry 8.69.1 or Crashlytics 21.1.1 started before or after us both store the crash.

## Expo app

`example-expo/`: **Expo SDK 58** (`expo` 58.0.26), **React Native 0.88.1**, React 19.3.0, `react-native-nitro-modules`
0.37.2, all pinned exactly. SDK 58 is the newest Expo SDK (npm `latest`, 2026-11-24) and bundles the same RN as the bare
app. Built locally with Xcode 27.1.

- **Routing:** Expo Router (`expo-router/entry`); `app/index.tsx` renders the bare example's `ScenariosScreen`.
- **Init: JS fallback.** No native init. `index.js` calls `startReactNativeSdk({serviceName: 'verify', exportConfig:
  {url, headers: {'x-api-key': 'test'}}})` (no `serviceVersion`) before loading Expo Router and the
  `ScenariosScreen`, whose later `startReactNativeSdk()` calls get that first handle. Native reports `testMode` from its
  build flag; the config has no test fields.
- **Metro:** `withOtel(mergeConfig(getDefaultConfig(__dirname), …))` with Expo's `getDefaultConfig`; same single-copy
  resolver setup as the bare app (blocks the root's and `example/`'s React Native copies). Babel: `babel-preset-expo`
  plus the bare example's `OTEL_TEST_MODE` inline plugin.
- **Autolinking:** Expo autolinking reads `example-expo/react-native.config.js`, which points at the repo root and at
  the bare example's TestNative, so the `cross-*` scenarios run on Expo too.
- **Config plugins** (`app.json`): the package's own `react-native-open-telemetry` (`app.plugin.js`) adds
  `pod 'ReactNativeOpenTelemetryCore', :path => '../..'` to the Podfile, as in any Expo app. Expo resolves it by
  package name: `example-expo`'s `postinstall` links `node_modules/react-native-open-telemetry` to the repo root (bun
  cannot install the root as a `file:` dependency: it looks for the root's `patches/` relative to the app). Then the
  example-only `example-expo/plugins/withOtelExample.js` sets `usesCleartextTraffic` (the collector is plain HTTP) and
  adds the bundle task inputs. `build:e2e:*` turns test mode on.
- **R8:** Expo release builds minify (`android.enableMinifyInReleaseBuilds=true`). The library now ships
  `android/consumer-rules.pro`: `-dontwarn` for otel-java's optional compile-only classes, and a keep rule for
  `io.opentelemetry.sdk.resources.**`, which otel-java's `ResourceMarshaler` reaches by reflection
  (`EntityUtil.getEntities`). Without it every export threw `Error calling getEntities on Resource` and nothing arrived.
- **Not on Expo:** `native-init-failure` (`targets: ['android-bare', 'ios-bare']`): the bad URL goes to the bare app's
  native init, and the Expo app has none. `fast-refresh-idempotent` runs on the bare dev builds only, locally.

## Web

The `web` target is the Expo app's Metro web export (`example-expo`, `expo export -p web`): its `ScenariosScreen`
through react-native-web 0.21.4 (react-dom 19.3.0). `index.js` inits first with
`startReactNativeSdk({serviceName: 'verify', exportConfig: {url: 'http://localhost:4318/v1/traces', headers: {'x-api-key':
'test'}}})`, so every scenario runs through the **web SDK** (own `TracerProvider`, `BatchSpanProcessor`, OTLP/proto
exporter), not a harness provider. Metro resolves the package through its `exports` (`browser` →
`lib/module/index.web.js`); on web, `metro.config.js` maps `react-native-nitro-modules` to `nitro-stub.web.ts` (no
HybridObjects: no native `testMode` line, scenarios get no `native`).

- **Test mode:** `isTestModeBuild()` reads plain `process.env.OTEL_TEST_MODE` inside a `try` (a browser has no
  `process`). That one form is what the Babel plugin (`example/inlineTestMode.js`, on every platform) and Jest's real
  `process` both see. The e2e config builds with `OTEL_TEST_MODE=1`.
- **Runner:** the `web` target (`web({browser: 'chromium'})`) starts `bun run web:e2e` in `example-expo/`
  (`expo export -p web` + `expo serve` on `localhost:4173`); its log is `.e2e/logs/web.log`. `app.restart()`
  opens a new page, the cold start. The collector answers CORS (`OPTIONS` 204, `allow-headers: *`).
- **Probe:** `babel-preset-expo` keeps native `async` on web; `example-expo/babel.config.js` adds the two async
  plugins for the web platform, so the bundle has no native `async`/`for await`; no `com.callstack.context.degraded`
  scope attribute in any web file.
- **Files:** web compares against the same `<name>.otlp.json` as every other platform, with no exceptions. The proto
  exporter changes nothing visible.
- **collector-down:** the OTel JS exporter retries a 503 inside the export (backoff 1 s ×1.5, ±20 %), so the first
  `flush` resolves after the three refusals (~4.7 s; up to 5.7 s): the web flush timeout is 10 s.
- **nest-timers-microtasks:** browsers have no `setImmediate`; there the `immediate` step is one more `setTimeout(0)`,
  so all runners keep one shape.
- **Not on web:** `cross-*` (TestNative is native), `native-init-failure` (bare native init), `flush-after-reload`
  (the native reload; a page reload drops the JS context, a different guarantee), `background-flush` (app
  background; the browser `pagehide` flush is not covered), `fast-refresh-idempotent`, `native test mode reaches initialize`.

## Sessions

Every span in every expected file carries `session.id`: test mode gives sequential session ids (`0c…01`, `0c…02`, on
every platform and in the jest runner), a 2 s `backgroundInactivityTimeout` and a 30 s `maxLifetime`
(`TEST_SESSION_TIMEOUTS`; the Kotlin and Swift cores repeat them). Each test cold-starts the app, so a scenario's spans
are in session 1 unless it rotates on purpose. `session-max-lifetime` waits 31 s; the done timeout is 60 s.

- `session-rotation`: the scenario shows `waiting-background` and waits for AppState `background` then `active`; the test
  goes home (web: hides the page) for 4 s and comes back. **Web:** headless Chromium never hides a background tab
  (checked: after `browser.newTab()` the app tab still reported `visible` and fired no `visibilitychange`), so the
  test overrides `document.visibilityState` in the page and dispatches `visibilitychange`; the SDK and react-native-web's
  `AppState` read it as they would a real hide.
- `session-attribute` and `session-max-lifetime` need TestNative, so web has its own `session-max-lifetime-web`; on web
  `session.id` is checked by every other scenario's file.

## App lifecycle

Every bare app records start spans and lifecycle events in every scenario. The collector accepts their two scopes but doesn't count, refuse or
keep them, unless the scenario names them in `automaticScopes`. Their IDs start with `0d`, so no other expected file depends on them.

- `lifecycle-background-foreground` compares the three events. iOS has them under `ios.app.state` (`iosView`).
- `app-start-cold` (Android) and `app-start-cold-ios` have a file each, because upstream records different spans. The app comes back
  from the background once, so they also cover `hot` and `app.resume`, and that upstream's other activity spans are dropped.
- `app-start-cold-js-init` (Expo) proves that a JS init has no native span, and that `markAppReady()` still has the start time.
  It then reloads the JS and calls it again: there is still one `app.ready`.
- `app-start-cold` always has a `js.bundle`: without `loadReactMarkerLibraryBeforeBundle()`, React Native loses its bundle times in the bare Android app.
- Times are pinned to whether the span lasted (not `js.bundle`: Android measures it in whole milliseconds, and it can take less than one), and iOS launch measurements to `measured`. The scenario itself fails when the process did not start
  before its JS, or when `getAppStart()` still returns a start after the app was away.

## Sampling

The ratios are fixed at init, so `sampling.e2e.ts` launches the app with them: the bare apps read launch options
(`otel-<name>` files on Android, `--otel-<name>=` arguments on iOS, as for the bad URL of `native-init-failure`), web
reads the query string. `sampling-off` runs twice, by session and by trace. `sampling-ratio` picks a ratio between the
second and third sequential JS trace IDs, so exactly two of four traces arrive. A session ratio between 0 and 1 is
random by design; the unit tests cover the draw.

## Navigation

The bare app renders `ScenariosScreen` inside a React Navigation native stack, the Expo app through Expo Router
(`example-expo/app/`). Only the `navigation-*` scenarios register their container with `NavigationInstrumentation`, so no other expected file carries
`app.screen.name` from it. Navigation spans run on the real clock, so `harness/normalize.ts` pins their times too, keeping
only whether they lasted. The unit tests in `NavigationInstrumentation.test.ts` check exact durations.

The scenarios navigate from a task (`setTimeout`), as a press does. From inside an effect, React renders the new screen
before the tracker's microtask runs, so with React Navigation `details.mounted` would carry the previous screen (README,
known limitations; seen on android-bare).

## Presses

`ScenariosScreen` shows press targets while a `press-*` scenario runs, and the harness taps the ones in the scenario's `taps` and holds the ones in `longPresses`. Only these scenarios enable
`UserActionInstrumentation`, so the tap that starts every other scenario is not a span. Each target blocks JS for 1 s between the native touch and the handler, and
`harness/normalize.ts` pins the press span to a duration only when it lasted 500 ms: a span that starts in JS instead of at the native
touch time fails. How much of a long press counts as the hold is checked in `UserActionInstrumentation.test.ts`.

Each target re-renders once before it gets its `testID`: React keeps two copies of a component's props, and a span that reads the
old copy has `before-rerender` as its `app.widget.id`.

`Pressability` and `PressResponder` are internals of React Native and react-native-web; the scenarios fail when they change.

## Failure scenarios

Each has its own e2e file; the ScenariosScreen does not `forceFlush()` after `collector-down`,
`flush-after-reload` and `background-flush`, so the test decides what exports. Test-mode-only screen controls:
`flush` (a JS `forceFlush()`, shows `flush-done-<n>`), `reload` (`TestNative.reload()`) and `patch-identity`.

- **Test mode has no timed export.** Test-mode native cores set the batch processor's schedule delay to 120 s
  (default 5 s), so within a device test only a flush or the background hook sends anything. Without it,
  `background-flush` and `flush-after-reload` would pass on the timer alone.
- `collector-down`: `refuse(503, 3)` after `begin`, `scenario-done` within 2 s, then three `flush` taps (each
  resolves while the collector refuses); the span arrives once. Android: otel-java retries a 503 inside the export.
  **iOS:** the batch stays on disk, and each flush tries it again.
- `native-init-failure`: the example's native init gets `exportUrl = "not a url"`, in test-mode builds only.
  iOS: launch argument `--otel-export-url=not a url` (AppDelegate, `#if OTEL_TEST_MODE`; the Podfile adds the
  condition to the app target). Android: `Application.onCreate` cannot see launch arguments (they reach the
  Activity), so the test writes `/sdcard/Android/data/opentelemetry.example/files/otel-export-url` (mode 644, removed
  afterwards and before each install's warm-up launch) and `OtelInit.kt` (called from `MainApplication`) reads it. Asserted: exactly one log line with `telemetry is off` (native `RNOtel`
  plus JS `[react-native-open-telemetry]` lines), `scenario-done` (the no-op `forceFlush()` resolved), and the empty
  expected file. JS no longer repeats a native-first failure that native already reported (`alreadyInitialized`).
- `flush-after-reload`: `reload`, then `flush` must resolve within 5 s, the span arrives once.
  **Step 0:** `DevSettings.reload()` is a no-op in release builds (JS side, `__DEV__` only), on both platforms. The
  example's TestNative `reload()` calls `ReactHost.reload` / `RCTTriggerReloadCommandListeners`, the native reload
  that OTA updaters use, so this runs on the release builds, per PR, with no extra build.
- `background-flush`: `device.home()` right after `scenario-done`; something must arrive within 15 s. Android: no
  `am_anr` for the app in the events log. Checked: without `home()` nothing arrives within 15 s on either platform.
- `global-attributes-after-reload`: test-mode control `set-global` (`setGlobalAttributes({'user.tier': 'pro'})`, shows
  `global-set`), then `reload`; once `global-set` is gone the scenario's JS and native spans must both carry `user.tier`.
- `fast-refresh-idempotent` (dev builds + Metro: local only): each of two
  edits of `lib/module/setup.js` appends `globalThis.__otelRefreshes += 1`; Metro hot-updates it, it re-runs
  `installContextPatch`, and `patch-identity` must read `same refreshes=<n>` (`then`/`setTimeout` are still the
  functions first seen; a full reload would reset the count). Then `nest-after-await` must match its own expected
  file. The test edits `lib/`, so run `bun run prepare` first; a killed run leaves the extra line in
  `lib/module/setup.js`, which `bun run prepare` clears. Run it:

  ```sh
  cd example/android && OTEL_TEST_MODE=1 ./gradlew :app:assembleDebug -PotelTestMode=true
  cd example/ios && OTEL_TEST_MODE=1 xcodebuild -workspace OpenTelemetryExample.xcworkspace -scheme OpenTelemetryExample \
    -configuration Debug -sdk iphonesimulator -derivedDataPath build build
  cd example && OTEL_TEST_MODE=1 bunx react-native start   # keep running; Android also: adb reverse tcp:8081 tcp:8081
  E2E_DEV=1 bunx e2e run --target android-dev --grep=fast-refresh-idempotent   # then ios-dev: both edit the same file
  ```

  If watchman reports recrawls, restart Metro: a dead watch never delivers the edit.

## Android cold start with `RNOtel.start` (2026-11-24)

`adb shell am start -W -n opentelemetry.example/.MainActivity` after `am force-stop`, 6 launches each, Pixel_9
emulator (API 36, arm64), release test-mode build. `TotalTime` (ms):

| Build | runs | min | median |
| --- | --- | --- | --- |
| before (no `RNOtel.start`, JS-direct) | 178, 194, 401, 327, 228, 180 | 178 | 211 |
| after (`RNOtel.start` in `MainApplication.onCreate`) | 265, 206, 234, 293, 316, 191 | 191 | 250 |

Emulator noise (±100 ms between runs) is larger than the difference; `RNOtel.start` builds the resource, the
batch processor and the provider, but no exporter or OkHttp client (built on the first export, on the BSP thread).

## Device capability check (2026-11-23)

What the failure scenarios (reload, fast refresh, background flush) need from agent-device.
iOS: iPhone 18 Pro simulator, iOS 27.0, Xcode 27.1, agent-device 0.21.36 (T3 device panel), RN 0.88.1 Debug build + Metro.

| Capability | iOS simulator | Android emulator (Pixel_9) |
| --- | --- | --- |
| JS reload | ✓ `agent-device metro reload` (Metro re-bundled; screen state reset). Release: native reload via TestNative | ✓ release: native reload via TestNative, e2e `flush-after-reload`. `DevSettings.reload()` is a no-op in release |
| Fast refresh (dev build) | ✓ editing `ScenariosScreen.tsx` text showed on device with React state kept | ✓ e2e `fast-refresh-idempotent` on `android-dev` |
| Background and back | ✓ `agent-device home`, then `open opentelemetry.example`: UIKit logged the background task end and `UIApplicationWillEnterForegroundNotification`; state kept. `appstate` still says `runningForeground` after `home` (known iOS quirk, documented by e2e), so check lifecycle in the log, not `appstate` | ✓ `device.home()` in e2e `background-flush` |
| Read logs | ✓ `agent-device logs start/stop` captures the app's unified log, `NSLog` lines included (`RNOtel handOff …`). The e2e harness reads with `xcrun simctl spawn <udid> log show --predicate 'process == "OpenTelemetryExample" …'` | ✓ via the e2e harness: `adb logcat -d -s RNOtel:I` (tracer-bullet test green; the test was later retired) |

**Blocker (Android, interactive only):** the T3 device panel could not open `Pixel_9`:
`Failed to allocate an emulator port for Pixel_9 … avdmanager: … Unable to locate a Java Runtime.`
The T3 host process has no `JAVA_HOME`, so `avdmanager list avd` fails. The emulator itself boots and the e2e runner
(`@e2e-dev/mobile`, agent-device 0.21.39) drives it fine. The Android column was filled in through e2e tests.

## Scenarios

One file per guarantee in `tests/scenarios/`, named after it, with one exact `tests/expected/<name>.otlp.json` that
every platform compares against. It is drafted with `VERIFY_UPDATE=1` (or `VERIFY_E2E_DRAFT=1` for e2e-only scenarios,
from Android or web) and reviewed by the author. `pending` scenarios report as `todo`; un-pend a scenario once it passes.

Every file uses the JS runner's resource, `service.name` only. Apps send the resource they send in production;
`harness/normalize.ts` drops the ones that differ per platform (`PLATFORM_ATTRIBUTES`) before comparing. Any other attribute the SDK adds fails
every scenario.
`platform-resource.e2e.ts` checks them.

e2e targets are android, ios and web unless the Runners column names them.

| Scenario | Guarantee | Task | Runners | Status |
| --- | --- | --- | --- | --- |
| `nest-after-await` | a span after `await` is a child of the span active before it | 10 | jest, e2e | passing |
| `nest-timers-microtasks` | `setTimeout`/`setImmediate`/`queueMicrotask` callbacks keep their scheduling context, also after the parent ended | 10 | jest, e2e | passing |
| `nest-promise-all-race` | `Promise.all`/`race` branches and the code after them keep the parent | 10 | jest, e2e | passing |
| `concurrent-interleaved` | interleaved async jobs keep their own parents; work after the join is a root | 10 | jest, e2e | passing |
| `root-no-leak` | after a span's work ends, later work (fast path included) starts new roots | 10 | jest, e2e | passing |
| `captured-then` | exception: a `then` captured before the patch loses the parent | 10 | jest, e2e | passing |
| `async-generator` | async generator bodies and `for await` keep the parent | 10 | jest, e2e | passing |
| `error-in-callback` | a throwing callback still restores context | 10 | jest, e2e | passing |
| `never-settling-promise` | a never-settling promise does not leak its span into later work | 10 | jest, e2e | passing |
| `interval-new-root` | exception: each `setInterval` tick is a new root | 10 | jest, e2e | passing |
| `batching-shared-queue` | exception: a shared queue runs work as its first enqueuer (pinned wrong parent) | 10 | jest, e2e | passing |
| `nest-raf` | a `requestAnimationFrame` callback keeps its scheduling context | 13 | e2e | passing |
| `event-emitter-listener` | a synchronous `DeviceEventEmitter` listener is a child of the emitter's span | 13 | e2e (android, ios) | passing |
| `handoff-basic` | a span crosses the seam intact | 8, 15, 18 | e2e | passing |
| `rich-span` | every attribute type, events, links, status, scope survive the seam | 8, 15, 18 | jest, e2e | passing |
| `odd-attributes` | NaN, ±Infinity, -0, big ints, empty arrays survive the seam | 8, 15, 18 | e2e | passing |
| `export-headers` | configured export headers are sent on every request | 16, 19, 23, 24, 25 | e2e | passing |
| `cross-js-to-native` | a native span started from JS is a child of the JS span | 26 | e2e (android, ios) | passing |
| `cross-native-to-js` | a JS span started under a native span's context is its child | 26 | e2e (android, ios) | passing |
| `collector-down` | app never blocks; spans arrive exactly once when the collector is back | 23, 27 | e2e | passing |
| `native-init-failure` | one error log, no-op SDK, nothing exported | 27 | e2e (android-bare, ios-bare) | passing |
| `flush-after-reload` | `forceFlush()` resolves across a JS reload; spans arrive once | 27 | e2e (android, ios) | passing |
| `background-flush` | spans and native metrics are exported on background without `forceFlush()` | 27 | e2e (android, ios) | passing |
| `fast-refresh-idempotent` | fast refresh does not stack the patch: `then`/`setTimeout` keep their identity across refreshes | 27 | e2e (android-dev, ios-dev; local only) | passing (local) |
| `global-attributes` | a span carries the global attributes set when it started, overwriting its own start values; `null` removes a key | #48 | e2e | passing |
| `global-attributes-native` | global attributes set in JS reach native spans | #48 | e2e (android, ios) | passing |
| `global-attributes-after-reload` | native keeps global attributes across a JS reload and JS reads them back | #48 | e2e (android, ios) | passing |
| `session-attribute` | JS and native spans share one `session.id` | #44 | e2e (android, ios) | passing |
| `session-rotation` | background (web: tab hidden) past the timeout gives a new `session.id` with `session.previous_id` | #44 | e2e | passing |
| `session-max-lifetime` | JS and native spans after the max lifetime carry the new `session.id` | #44 | e2e (android, ios) | passing |
| `session-max-lifetime-web` | JS spans after the max lifetime carry the new `session.id` | #44 | e2e (web) | passing |
| `network-fetch-js` | a JS `fetch` is one client span under the active span, and the server receives its `traceparent` | #64 | e2e | passing |
| `network-no-double-span` | one `fetch` and one `XMLHttpRequest` are exactly one client span each | #64 | e2e | passing |
| `network-ignored-url` | a JS request to an ignored URL creates no span and carries no `traceparent` | #46 | e2e | passing |
| `network-propagation-target` | `traceparent` reaches only the URLs in `propagateTraceHeaderCorsUrls` | #46 | e2e | passing |
| `network-native` | a native request is one client span under the native span, and the server receives its `traceparent` | #65, #66 | e2e (android, ios) | passing |
| `network-native-ignored-url` | a native request to an ignored URL creates no span and carries no `traceparent` | #65, #66 | e2e (android, ios) | passing |
| `network-native-propagation-target` | native requests send `traceparent` only to the URLs in `propagateTraceHeaderCorsUrls` | #65, #66 | e2e (android, ios) | passing |
| `network-native-error` | a failed native request ends its span with an error and an `error.type` | #66 | e2e (ios) | passing |
| `network-export-not-traced` | OTLP exports create no spans | #64 | e2e | passing |
| `sampling-off` | a ratio of 0, by session or by trace, exports no JS or native span | #45 | e2e (android-bare, ios-bare, web) | passing |
| `sampling-ratio` | a trace ratio keeps exactly the expected traces | #45 | e2e (android-bare, ios-bare, web) | passing |
| `sampling-parent-cross` | a not-sampled parent gives no exported child, JS to native and native to JS | #45 | e2e (android, ios) | passing |
| `navigation-stack` | React Navigation: each screen change is one span, under the active span or a root without one; spans on the new screen, from its first effect on, carry its `app.screen.name` | #39 | e2e (android-bare, ios-bare) | passing |
| `navigation-expo-router` | the same with Expo Router, except that the active span is lost in its queue, so every span is a root | #39 | e2e (android-expo, ios-expo, web) | passing |
| `navigation-native-span` | a native span after navigating carries `app.screen.name` | #39 | e2e (android-bare, ios-bare) | passing |
| `press-root` | a press is a root span from the native touch time; spans in its handler, also after `await`, are its children | #37 | e2e | passing |
| `press-throws`, `press-throws-web` | a press whose handler throws has the status ERROR, and the `exception` log record has its trace and span ID | #37 | e2e (android, ios; web) | passing |
| `press-long` | a long press is a root span named by the visible text (`captureWidgetText`); spans in its handler are its children | #37 | e2e | passing |
| `press-text-input` | a tap that focuses a text field is not a press span | #37 | e2e (android, ios) | passing |
| `press-no-leak` | two presses with overlapping async work are two traces that share nothing | #37 | e2e | passing |
| `js-error-uncaught`, `js-error-uncaught-web` | an uncaught error is one `exception` log record, also when nothing is sampled | #67 | e2e (android, ios; web) | passing |
| `js-error-render` | an uncaught render error is reported exactly once | #67 | e2e (android, ios) | passing |
| `js-rejection-unhandled`, `js-rejection-unhandled-web` | an unhandled rejection is one record, on mobile in the trace it failed in | #67 | e2e (android, ios; web) | passing |
| `disk-offline-relaunch` | a span, a log, and a JS and a native counter recorded offline arrive once after a kill and relaunch, with their own session and resource | #52 | e2e (android, ios) | passing |
| `disk-fatal-error-offline` | a fatal JS error that could not be sent arrives on the next launch | #52 | e2e (android, ios) | passing |
| `disk-rejected-batch` | a 400 drops only its own batch | #52 | e2e (android, ios) | passing |
| `disk-buffering-off` | nothing is stored when `diskBuffering` is off | #52 | e2e (android-bare, ios-bare) | passing |
| `disk-buffering-turned-off`, `disk-buffering-turned-off-without-export` | what was stored before `diskBuffering` was turned off is deleted, not sent, also when the export url is invalid | #52 | e2e (android-bare, ios-bare) | passing |
| `disk-write-failure`, `disk-write-failure-metrics` | a batch that cannot be written to disk is sent directly | #52 | e2e (ios) | passing |
| `disk-size-limit` | each signal keeps 10 MB before the oldest batch is dropped | #52 | e2e (android-bare, ios-bare) | passing |
| `crash-android-next-launch` | an uncaught JVM exception is one `app.crash` log record on the next launch, however late, with the session and resource of the launch that crashed | #68 | e2e (android) | passing |
| `crash-android-after-js-error` | a crash after a fatal JS error that the app handled itself is still reported | #68 | e2e (android) | passing |
| `crash-android-unreportable` | the app still closes when the crash cannot be reported | #68 | e2e (android) | passing |
| `crash-ios-at-launch` | two crashes in a row, the second at launch, keep their own sessions and versions | #69 | e2e (ios-bare) | passing |
| `crash-ios-next-launch`, `crash-ios-mach`, `crash-ios-signal` | a native crash is one `app.crash` log record on the next launch, with the session and resource of the launch that crashed | #69 | e2e (ios) | passing |
| `metrics-js` | every kind of JS instrument is exported with its values, unit, attributes, buckets and scope | #61 | e2e | passing |
| `metrics-native` | a native and a JS counter with one name are exported under one resource, each in its own scope | #61 | e2e (android, ios) | passing |
| `metrics-off` | without a metrics url nothing is exported and nothing fails | #61 | e2e (android-bare, ios-bare, web) | passing |

### Adding a scenario

1. `tests/scenarios/<guarantee-id>.ts`: `export default scenario('<guarantee-id>', async ({tracer, at}) => {…}, opts)`.
   Explicit `at(µs)` start/end times on every span; parents through `context.active()` (`startActiveSpan`), not
   explicit parent contexts. `opts.taps` are test IDs to tap once the scenario runs. `opts.runners` defaults to `['jest', 'e2e']`, `opts.targets` to
   `['android', 'ios', 'web']` (platforms or target names like `android-bare`; the e2e harness skips other targets); `pending: true` until it passes. A scenario with its own e2e test sets `ownTest: true`.
2. Un-pend, draft `<guarantee-id>.otlp.json` with
   `VERIFY_UPDATE=1 bun run test`, have the author review it, then `bun run check` must be green.
