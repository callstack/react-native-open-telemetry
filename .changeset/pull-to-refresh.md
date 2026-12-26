---
"react-native-open-telemetry": minor
---

`UserActionInstrumentation` traces pull to refresh on Android and iOS: a pull is one root `app.widget.refresh` span, with the
work started by `onRefresh`, also after an `await`, nested under it.