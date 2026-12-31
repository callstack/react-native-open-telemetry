---
"react-native-open-telemetry": patch
---

Render instrumentation: `app.component.changed_props` lists only what changed in that component. Before, two `RenderProfiler`s with the same name, or without one, were compared with each other. The warning about missing release setup now also appears when the first `RenderProfiler` mounts before the SDK starts.
