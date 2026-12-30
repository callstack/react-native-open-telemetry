# Privacy and offline

> **OpenTelemetry docs:** [Handling sensitive data](https://opentelemetry.io/docs/security/handling-sensitive-data/)

## Consent

There are two ways, depending on what you may collect before the user answers: [nothing](#collect-nothing-before-consent), or what native code records. For the second, start native on every launch, and JS once the user has agreed. When they withdraw, call `shutdown()`.

```ts
let sdk = hasAgreed ? startReactNativeSdk(config) : undefined;

const onAgree = () => {
  sdk = startReactNativeSdk(config);
};
const onWithdraw = () => sdk?.shutdown();
```

![Native code records from launch, JS only once the user agrees, and both stop when the user withdraws](../images/consent.svg)

**Native collects and sends what you listed there before the user answers**, and keeps doing so if they decline. With every native instrumentation on, that is:

* how long the app took to start, and when it goes to the background and comes back
* requests made by native code: all `URLSession` requests on iOS, only the clients you wrapped on Android
* native crashes and app freezes
* the spans, logs and metrics you record in native code yourself
* with each of them, the device model, OS and app version, and with all but metrics a random `session.id`

Nothing from JS is collected until you start it: no spans, logs, metrics, errors, presses or screens.

### Collect nothing before consent

Start native only when the answer stored on an earlier launch is yes. Store it where native code can read it, such as `SharedPreferences` or `UserDefaults`. When the user first agrees, JS starts native too, so give it the full config, native [instrumentations](../instrumentations/README.md) included. That launch has no native [app start](../instrumentations/app-start.md) spans; later ones do.

### When the user withdraws

`shutdown()` stops everything, in JS and native code: spans, logs, metrics, crash and freeze reports and the `traceparent` header on requests.

* **What was queued is sent first.** What can't be sent then is deleted from the device. This can take a few seconds; if the app is closed before the promise resolves, the rest stays [stored](#offline) and is sent the next time the SDK starts.
* **Call it from JS.** Native code has no `shutdown()` of its own yet.
* **It lasts until the app restarts.** Starting the SDK again before that has no effect, and native starts again on the next launch unless your code skips it.
* **The SDK does not store the answer.** Keep it in your app, and check it on every launch.

## Offline

On Android and iOS, spans, logs and metrics are written to disk before they are sent, and deleted once the server has answered. What could not be sent is sent later or on the next launch, with the session and resource it was recorded with. On web nothing is stored. It is on by default; turn it off where the SDK starts:

```kt
RNOtel.start(this) {
    diskBuffering {
        enabled = false
    }
}
```

```swift
RNOtel.start { c in
  c.diskBuffering = .init(enabled: false)
}
```

```ts
startReactNativeSdk({
  diskBuffering: {
    enabled: false,
  },
});
```

![Telemetry recorded without a connection is stored on the device and sent when the connection is back](../images/offline.svg)

Each signal keeps about 10 MB for up to 18 hours, unencrypted in the app's cache folder: once it holds more, a new batch (4 MB at most) replaces the oldest. Android can hold more for a while, because each new batch removes only one old one. What cannot be stored, for example on a full disk, is sent directly, and lost if that fails. Starting the SDK with `diskBuffering` off deletes what earlier launches stored, crash reports included, without sending it; from JS, this needs an export `url`.

Spans and logs reach the disk within 5 seconds, metrics within 60 seconds, and all of them when the app goes to the background (JS metrics on iOS: [if there is time](metrics.md)): what is newer is lost if the app is killed. If the app is killed between a send and its answer, that batch is sent twice.

## Built on

Storage on the device is OpenTelemetry's own: [disk-buffering](https://github.com/open-telemetry/opentelemetry-java-contrib/tree/main/disk-buffering) on Android and [PersistenceExporter](https://github.com/open-telemetry/opentelemetry-swift/tree/main/Sources/Exporters/Persistence) on iOS.
