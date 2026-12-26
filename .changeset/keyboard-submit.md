---
"react-native-open-telemetry": minor
---

`UserActionInstrumentation` now traces submits from the keyboard: an `onSubmitEditing` of a `TextInput` is one root
`app.widget.submit` span on Android, iOS and web, with the work its handler starts nested under it. The typed text is never
recorded, whatever `captureWidgetText` says.