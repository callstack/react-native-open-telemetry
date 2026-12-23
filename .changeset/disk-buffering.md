---
"react-native-open-telemetry": minor
---

Spans and logs are stored on disk on Android and iOS until they are sent, also across app launches. Turn it off with
`diskBuffering`. On iOS, one batch rejected by the server no longer blocks every later one.
