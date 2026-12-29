---
"react-native-open-telemetry": minor
---

With `CrashInstrumentation`, native iOS crashes are stored on the device and exported on the next launch as `app.crash` log records, once a `logs` url
is set. Turning `diskBuffering` off turns them off too.
