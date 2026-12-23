---
"react-native-open-telemetry": minor
---

Android and iOS record the native app start (`AppStart`, `app.start`) and send a `device.app.lifecycle` event when the app
goes to the background or comes back. `getAppStart()` lets you measure the whole start, up to your first screen.
