---
"react-native-open-telemetry": minor
---

Render errors caught by an error boundary are exported as `exception` log records with the severity `ERROR` on Android and iOS.
If your boundary already reports them itself, remove that there, or each arrives twice.
