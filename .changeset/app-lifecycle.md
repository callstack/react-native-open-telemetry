---
"react-native-open-telemetry": minor
---

Android and iOS record the native app start (`AppStart`, `app.start`) and send a `device.app.lifecycle` event when the app
goes to the background or comes back. `markAppReady()` ends the whole start
when your app is ready, and `getAppStart()` lets you add spans of your own.
