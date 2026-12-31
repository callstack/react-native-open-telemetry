---
"react-native-open-telemetry": patch
---

When another library already registered parts of `@opentelemetry/api`, the SDK logs one error that names them, instead of one error per part.
