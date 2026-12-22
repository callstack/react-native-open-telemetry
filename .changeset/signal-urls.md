---
"react-native-open-telemetry": minor
---

Breaking: each signal has its own export url. `exportConfig.url` is now `exportConfig.traces.url`, next to
`exportConfig.logs.url` (natively `export { traces { url }; logs { url } }`).
