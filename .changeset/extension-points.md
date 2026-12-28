---
"react-native-open-telemetry": minor
---

Extension points: `SdkConfig` gains `logRecordProcessors` (upstream `LogRecordProcessor`s, run before the hand-off
or the batch exporter) and `views` (upstream `ViewOptions`, reaching the `MeterProvider`), alongside the shipped
`spanProcessors`. All three cover the JS pipeline on every platform.