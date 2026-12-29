---
"react-native-open-telemetry": minor
---

`AppStartInstrumentation` records the native app start (`AppStart`, `app.start`) on Android and iOS, and `LifecycleInstrumentation` sends a `device.app.lifecycle` event when the app
goes to the background or comes back. `markAppReady()` ends the whole start
when your app is ready, and `getAppStart()` lets you add spans of your own.
