---
"react-native-open-telemetry": minor
---

With `ErrorsInstrumentation`, uncaught JS errors, render errors and unhandled promise rejections are exported as `exception` log records on Android,
iOS and web, once `exportConfig.logs.url` is set.
