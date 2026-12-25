---
"react-native-open-telemetry": minor
---

Install `@opentelemetry/api` in your app: it is now a peer dependency, so your code and the SDK always share one copy. An unhandled
rejection from OpenTelemetry's `withActiveSpan` is now logged in its span on Android and iOS.
