---
"react-native-open-telemetry": minor
---

Logs from JS (`logs.getLogger`) and native code (`RNOtel.logger`) are exported on Android, iOS and web, once
`exportConfig.logs.url` is set. The log record body crosses the seam, and every record carries `session.id` and the
global attributes.
