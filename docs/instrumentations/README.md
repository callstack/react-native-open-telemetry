# Instrumentations

An instrumentation records something in your app for you. Only the ones you list run. Without any, the SDK sends just the spans, logs and metrics you create yourself.

```ts
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { ErrorsInstrumentation } from 'react-native-open-telemetry/errors';
import { NetworkInstrumentation } from 'react-native-open-telemetry/network';

startReactNativeSdk({
  instrumentations: [
    new NetworkInstrumentation(),
    new ErrorsInstrumentation(),
  ],
  // …
});
```

## Available instrumentations

| Records | Class | Import in JS from | Android | iOS | Web |
| --- | --- | --- | --- | --- | --- |
| [Requests](network.md) | `NetworkInstrumentation` | `/network` | ✓ | ✓ | ✓ |
| [JS errors](errors.md) | `ErrorsInstrumentation` | `/errors` | ✓ | ✓ | ✓ |
| [Native crashes](crashes.md) | `CrashInstrumentation` | `/crash` | ✓ | ✓ | |
| [App freezes](app-freezes.md) | `AnrInstrumentation` | `/anr` | Android 11+ | ✓ | |
| [App start](app-start.md) | `AppStartInstrumentation` | native code only | ✓ | ✓ | total time only |
| [Foreground and background](lifecycle.md) | `LifecycleInstrumentation` | `/lifecycle` | ✓ | ✓ | |
| [Session start and end](../core/sessions.md#sessions) | `SessionInstrumentation` | `/session` | ✓ | ✓ | ✓ |
| [Navigation](navigation.md) | `NavigationInstrumentation` | `/navigation` | ✓ | ✓ | ✓ |
| [Presses](user-actions.md) | `UserActionInstrumentation` | `/user-action` | ✓ | ✓ | ✓ |
| [Renders](render.md) | `RenderInstrumentation` | `/render` | ✓ | ✓ | debug builds only |

Errors, crashes, freezes, foreground and background, and session events are sent as logs, so they need a [`logs` url](../setup.md#export-settings).

## Where to list them

It depends on [how you start the SDK](../setup.md).

**Only in JS:** list everything in `startReactNativeSdk`. On iOS, `NetworkInstrumentation` then also covers requests made by native code.

**In native code and in JS:** list each one on the side that records it.

| In `RNOtel.start` | In `startReactNativeSdk` |
| --- | --- |
| native crashes | JS errors |
| app freezes | navigation |
| app start | presses |
| foreground and background | renders |
| session start and end | |
| requests made by native code (iOS) | requests made by JS |

If you list a crash, freeze, foreground and background, or session instrumentation only in JS after a native start, it is ignored with a warning and records nothing.

On Android, requests made by native code need no instrumentation in the list. You [wrap the client](network.md#requests-made-by-native-code) instead.

## Use other instrumentations

The lists also take instrumentations written by you or someone else:

| Language | Type |
| --- | --- |
| JS | `Instrumentation` from [`@opentelemetry/browser-api`](https://github.com/open-telemetry/opentelemetry-browser) |
| Kotlin | `AndroidInstrumentation` from [opentelemetry-android](https://github.com/open-telemetry/opentelemetry-android) |
| Swift | `RNOtelInstrumentation`: a `name`, and an `install()` that runs once the SDK has started and can use `RNOtel.tracer` and `RNOtel.logger` |

## Turn them off

`shutdown()` stops all of them, together with [the rest of the SDK](../core/privacy-and-offline.md#when-the-user-withdraws). A JS instrumentation you don't import isn't in your bundle.
