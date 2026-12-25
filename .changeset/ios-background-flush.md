---
"react-native-open-telemetry": patch
---

iOS sends logs, traces and metrics at the same time when flushing, so a slow upload of one no longer delays the others when
the app goes to background.
