# Sessions and users

> **OpenTelemetry docs:** [What is a resource?](https://opentelemetry.io/docs/concepts/resources/) · [Session attributes](https://opentelemetry.io/docs/specs/semconv/general/session/) · [User attributes](https://opentelemetry.io/docs/specs/semconv/registry/attributes/user/)

Every span and log says which session and app it came from, on Android and iOS also which device, and most also [which user](#users-and-other-global-attributes). [Metrics](metrics.md) carry no session or user.

## Sessions

Every span carries `session.id`, and `session.previous_id` once a session has rotated. Native owns the session; JS reads it. A new session starts on cold launch (web: kept in `localStorage` across reloads), after the app was in the background (web: tab hidden) for `backgroundInactivityTimeout` (default 15 min), and when it is older than `maxLifetime` (default 4 h).

```kt
RNOtel.start(this) {
    session {
        backgroundInactivityTimeout = 5.minutes
        maxLifetime = 1.hours
    }
}
```

```swift
RNOtel.start { c in
  c.session = .init(
    backgroundInactivityTimeout: 5 * 60, // seconds
    maxLifetime: 60 * 60
  )
}
```

```ts
startReactNativeSdk({
  session: {
    backgroundInactivityTimeout: 5 * 60_000, // milliseconds
    maxLifetime: 60 * 60_000,
  },
});
```

`session.id` is an uppercase UUID on every platform. OpenTelemetry's own tools can read the same session: on Android pass `RNOtel.sessionProvider` (opentelemetry-android's `SessionProvider`); on iOS it is registered with opentelemetry-swift's `SessionManagerProvider`, which its `SessionSpanProcessor` and `SessionLogRecordProcessor` use by default.

![A session starts when the app opens. After 16 minutes in the background it ends, and a new one starts that names it in session.previous_id](../images/sessions.svg)

**To count sessions**, list `SessionInstrumentation` and set a `logs` url. Every new session then sends a [`session.start`](https://github.com/open-telemetry/semantic-conventions-client-side/blob/main/docs/events/session.md) event, so the number of sessions is the number of these events. When a session is replaced while the app runs, `session.end` is sent for it first, and the new `session.start` names it in `session.previous_id`.

```ts
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { SessionInstrumentation } from 'react-native-open-telemetry/session';

startReactNativeSdk({
  instrumentations: [new SessionInstrumentation()],
  // … serviceName and exportConfig
});
```

In Kotlin and Swift, add `SessionInstrumentation()` to `instrumentations` in `RNOtel.start`.

* **A session has no `session.end` when the app is closed or killed, or its last page is closed.** Its last record tells you when it was last active.
* **A JS or page reload sends nothing**, because the session goes on. On web, tabs of the same site share one session.
* **On iOS, use `RNOtel.logger` for your own logs.** `SessionInstrumentation`, `CrashInstrumentation` and `AnrInstrumentation` take opentelemetry-swift's global logger provider, and keep only their own records.
* **[Sampling](processing.md#sampling) doesn't apply**: every session sends its events.

## Users and other global attributes

Global attributes are added to every span and log recorded after you set them, in JS and in native code, JS errors included. Use them to say who the user is, with OpenTelemetry's [`user.id`](https://opentelemetry.io/docs/specs/semconv/registry/attributes/user/):

```ts
import { setGlobalAttributes } from 'react-native-open-telemetry';

setGlobalAttributes({ 'user.id': 'u-42' });
setGlobalAttributes({ 'user.id': null }); // when they sign out
```

```kt
import io.opentelemetry.api.common.Attributes

RNOtel.setGlobalAttributes(
    Attributes.builder()
        .put("user.id", "u-42")
        .build(),
)
RNOtel.removeGlobalAttributes("user.id")
```

```swift
RNOtel.setGlobalAttributes(["user.id": .string("u-42")])
RNOtel.removeGlobalAttributes("user.id")
```

* **Set them on every launch.** They are kept in memory only. On Android and iOS they survive a JS reload.
* **Once the JS SDK has started, set them from JS.** JS doesn't see a later change made in native code until it calls `setGlobalAttributes` itself or reloads.
* **[Native crashes](../instrumentations/crashes.md), [app freezes](../instrumentations/app-freezes.md) on Android and [metrics](metrics.md) don't carry them.** To find the user of a crash or freeze, look up its `session.id` in your other records.

## App and device

Every span, log and metric says which app and platform it came from. The SDK detects these [resource attributes](https://opentelemetry.io/docs/concepts/resources/):

| | Android | iOS | Web |
| --- | --- | --- | --- |
| `service.name` | app ID, `com.acme.shop` | bundle ID, `com.acme.shop` | – |
| `service.version` | version name, `1.4.0` | version, `1.4.0` | – |
| `os.name` | `Android` | `iOS` (also on iPad) | – |
| `os.type` | `linux` | `darwin` | – |
| `os.version` | `16` | `27.0.0` | – |
| `android.os.api_level` | `36` | – | – |
| `device.manufacturer` | `Google` | `Apple` | – |
| `device.model.identifier` | `Pixel 9` | `iPhone18,3` | – |
| `user_agent.original` | – | – | `Mozilla/5.0 (Macintosh; …` |
| `browser.language` | – | – | `en-US` |
| `browser.platform`, `browser.brands`, `browser.mobile` | – | – | `macOS`, `["Chromium 150"]`, `false`, only in browsers based on Chromium |
| `telemetry.sdk.language` | `java` | `swift` | `webjs` |

Your own values win: `serviceName` and `serviceVersion` first, then `resourceAttributes`. To send less about the browser, replace a value, such as `'user_agent.original': 'hidden'`.

* **Set a `serviceName` when your Android and iOS app IDs differ.** Otherwise your backend shows one app as two services.
* **An over-the-air update doesn't change `service.version`.** To tell updates apart, set an attribute of your own with [`setGlobalAttributes`](#users-and-other-global-attributes) in JS.

The SDK doesn't collect a device or installation ID.

## Built on

OpenTelemetry's sessions for [Android](https://github.com/open-telemetry/opentelemetry-android/tree/main/instrumentation/sessions) and [iOS](https://github.com/open-telemetry/opentelemetry-swift/tree/main/Sources/Instrumentation/Sessions), and its [session events](https://github.com/open-telemetry/semantic-conventions-client-side/blob/main/docs/events/session.md).
