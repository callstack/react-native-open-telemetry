# Foreground and background

With `LifecycleInstrumentation` and a `logs` url, every change is a [`device.app.lifecycle`](https://github.com/open-telemetry/semantic-conventions-client-side/blob/main/docs/events/device.md) event on Android and iOS. `android.app.state` or `ios.app.state` is `foreground` or `background`, and the event carries the session and your global attributes. The first `foreground` is the start of the app. List it [where the SDK starts](README.md#where-to-list-them): in native code if you start it there, otherwise in JS.
