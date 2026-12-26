---
"react-native-open-telemetry": minor
---

Turn telemetry on and off at runtime, for user consent. Start with `enabled: false`, then call `enable()` or `disable()` on
the SDK in JS, or on `RNOtel` in Kotlin and Swift. `disable()` deletes the spans, logs and crash reports that were not sent yet, and the choice is remembered.
