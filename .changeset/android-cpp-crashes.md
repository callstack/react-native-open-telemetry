---
"react-native-open-telemetry": minor
---

With `CrashInstrumentation`, crashes in C and C++ code on Android 11 and later are exported on the next launch as `app.crash` log records, once a `logs` url
is set. On Android 12 and later they have a native stack.
