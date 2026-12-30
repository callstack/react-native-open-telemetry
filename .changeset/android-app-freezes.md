---
"react-native-open-telemetry": minor
---

With `AnrInstrumentation` on Android 11 and later, a visible app that doesn't react to input for 5 seconds is exported on the next launch as a
`device.anr` log record with the main thread's stack, once a `logs` url is set. Turning `diskBuffering` off turns it off too.
