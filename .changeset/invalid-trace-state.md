---
"react-native-open-telemetry": patch
---

Android: when an app sets an invalid trace state entry, the span is exported without its trace state, as OpenTelemetry Java does. Before, the entry could be exported with a changed value.
