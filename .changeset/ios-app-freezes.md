---
"react-native-open-telemetry": minor
---

With `AnrInstrumentation` on iOS, a main thread that is stuck for 5 seconds is exported as a `device.anr` log record with its stack, once a `logs` url
is set. Turning `diskBuffering` off turns it off too.
