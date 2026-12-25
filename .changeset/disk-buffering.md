---
"react-native-open-telemetry": minor
---

Spans, logs and metrics are stored on disk on Android and iOS until they are sent, also across app launches. Turn it off with
`diskBuffering`. On iOS, one batch rejected by the server no longer blocks every later one.
On Android, a batch older than the 18 h read age is deleted on launch, also when its signal stored nothing new.
