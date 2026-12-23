---
"react-native-open-telemetry": major
---

v0: a rewrite around one trace across JS and native. Native-first init (`RNOtel.start` on Android and iOS) with a JS
fallback (`startReactNativeSdk`), a context patch that carries the active span through `await`, promises and timers,
and a `withOtel` helper for Metro. `fetch` and `XMLHttpRequest` are traced automatically; `ignoreUrls` and
`propagateTraceHeaderCorsUrls` choose the URLs. Requests made by native code are traced automatically on iOS (`URLSession`) and
through `RNOtel.callFactory(okHttpClient)` on Android. `instrumentations` takes OpenTelemetry instrumentations; `NavigationInstrumentation`
(`react-native-open-telemetry/navigation`) and `UserActionInstrumentation` (`react-native-open-telemetry/user-action`) are optional ones.
Every JS and native span carries `session.id` and `session.previous_id`, and the attributes set with `setGlobalAttributes`.

Breaking: needs React Native 0.88+ with the New Architecture and `react-native-nitro-modules`. `openTelemetrySDK` is replaced by
`RNOtel.start` and `startReactNativeSdk`, and `features.session.getSessionId` by the built-in sessions. Metrics are removed.
