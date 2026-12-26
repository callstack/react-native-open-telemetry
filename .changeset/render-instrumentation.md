---
"react-native-open-telemetry": minor
---

Render instrumentation: `RenderProfiler` from `react-native-open-telemetry/render` records one
`app.component.render` span per commit around its children, with `app.component.phase` and the prop keys
that changed. Debug builds report with no setup; release builds need the `@callstack/inspector` release
profiling setup documented in the README, and warn once when it is missing.