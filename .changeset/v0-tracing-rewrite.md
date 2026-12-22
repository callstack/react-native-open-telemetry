---
"react-native-open-telemetry": minor
---

v0: a rewrite around one trace across JS and native. Native-first init (`RNOtel.start` on Android and iOS) with a JS
fallback (`startReactNativeSdk`), a context patch that carries the active span through `await`, promises and timers,
and a `withOtel` helper for Metro. `fetch` and `XMLHttpRequest` are traced automatically; `ignoreUrls` and
`propagateTraceHeaderCorsUrls` choose the URLs. Requests made by native code are traced automatically on iOS (`URLSession`) and
through `RNOtel.callFactory(okHttpClient)` on Android. Navigation is traced through the optional `react-native-open-telemetry/navigation`. Removed (breaking):
metrics, session tagging and the `openTelemetrySDK` init.
