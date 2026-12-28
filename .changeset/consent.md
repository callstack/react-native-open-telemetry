---
"react-native-open-telemetry": minor
---

`shutdown()` now also stops the native SDK, so an app can stop all telemetry when the user withdraws consent: it sends what was queued, stops recording, crash reporting and `traceparent`, and deletes what is stored on the device.
