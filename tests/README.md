# Tests

A unit test sits next to the file it tests, as `<file>.test.ts`. Tests of the whole SDK are here.

```
tests/
  scenarios/          what the SDK does, one file per guarantee
  expected/           what it must export, one file per scenario
  scenarios.test.ts   runs the scenarios in Jest
  e2e/                runs them on devices and web
  harness/            fake collector and comparison
  package.test.ts     what npm publishes
  backends.test.ts    asks VictoriaLogs, Tempo and Prometheus about the expected files
  otlp.test.ts        sends what e2e recorded to the OpenTelemetry Collector
```

## Run

| Command | What it runs |
| --- | --- |
| `bun run check` | typecheck, lint, codegen check, Jest. No device needed. |
| `bun run e2e` | web, Android and iOS side by side |
| `bun run test:backends` | sends `expected/` through the documented [Collector config](../example/backends/otel-collector-config.yaml) to VictoriaLogs, Tempo and Prometheus, and queries them. Needs Docker, no device. |
| `bun run test:otlp` | sends the requests saved by the last Jest and e2e runs to the OpenTelemetry Collector, which rejects what isn't valid OTLP. Needs Docker. Add `-t web` for one platform. |
| `bun run e2e:<target>` | one of `web`, `android-bare`, `android-expo`, `ios-bare`, `ios-expo` |

Add `--grep=<scenario>` to run one scenario. The `e2e:*` scripts (macOS) rebuild the package and the app first, and wait for
runs in other worktrees. `bunx e2e run` alone tests the last build. Web needs Chromium once: `bunx e2e-web install chromium`.

## Add a scenario

1. Write `scenarios/<name>.ts`:

   ```ts
   export default scenario('<name>', async ({tracer, at}) => {
     tracer.startSpan('work', {startTime: at(0)}).end(at(10));
   });
   ```

   - Give every span explicit `at(µs)` times, and parent through `startActiveSpan`, not explicit contexts.
   - Options: `runners` (default `jest`, `e2e`), `targets` (default `android`, `ios`, `web`, or names like `android-bare`),
     `taps`, `longPresses`, and `pending` until it passes.
   - If it needs its own e2e test, set `ownTest: true` and write that test in `e2e/`.
2. Draft `expected/<name>.otlp.json` with `VERIFY_UPDATE=1 bun run test`, or `VERIFY_E2E_DRAFT=1` on Android or web for
   e2e-only scenarios. Review it by hand.
3. Add a row to [the scenario list](REFERENCE.md#scenarios).

An expected file changes only when the intended output changes.
