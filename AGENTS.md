# react-native-open-telemetry

OpenTelemetry SDK for React Native: one JS API, with a Kotlin and a Swift core behind a Nitro seam. Web is JS only.

- Design: [the spec](docs/superpowers/specs/2026-11-10-rn-otel-design.md). Its decisions are settled. Read §4 before touching
  the seam or the config.
- Tests: `<file>.test.ts` next to the file; tests of the whole SDK in `tests/`. How to run and add them:
  [tests/README.md](tests/README.md). Platform quirks and the scenario list: [tests/REFERENCE.md](tests/REFERENCE.md).
- No code comments. The reason goes in the spec, tests/REFERENCE.md or the PR.

## Spec first

The OpenTelemetry specification is the source of truth, and every agent reads it before deciding anything. Decisions go
through three layers, in this order:

1. **The [specification](https://opentelemetry.io/docs/specs/otel/).** Read the page that governs the decision:
   [traces](https://opentelemetry.io/docs/specs/otel/trace/),
   [metrics](https://opentelemetry.io/docs/specs/otel/metrics/sdk/),
   [logs](https://opentelemetry.io/docs/specs/otel/logs/sdk/),
   [context](https://opentelemetry.io/docs/specs/otel/context/),
   [OTLP](https://opentelemetry.io/docs/specs/otlp/) and
   [semantic conventions](https://opentelemetry.io/docs/specs/semconv/). We stay compliant with it, and API decisions
   are built on what it says.
2. **Other SDKs.** A developer-experience improvement may be added when it is a known standard among other SDKs and the
   specification allows it.
3. **Our own customisations**, last: only when we genuinely think we should differ, and still aligned with the
   specification.

## Upstream first

We ship OpenTelemetry's code and write only what connects it to React Native. Before writing instrumentation, a processor, a
sampler, an exporter, ID or time handling, or config parsing, find the upstream version:

| For | Look in |
| --- | --- |
| JS and web | [opentelemetry-js](https://github.com/open-telemetry/opentelemetry-js), [-js-contrib](https://github.com/open-telemetry/opentelemetry-js-contrib), [-browser](https://github.com/open-telemetry/opentelemetry-browser) |
| Android | [opentelemetry-java](https://github.com/open-telemetry/opentelemetry-java), [-java-instrumentation](https://github.com/open-telemetry/opentelemetry-java-instrumentation), [-java-contrib](https://github.com/open-telemetry/opentelemetry-java-contrib), [-android](https://github.com/open-telemetry/opentelemetry-android) |
| iOS | [opentelemetry-swift](https://github.com/open-telemetry/opentelemetry-swift) |
| Defaults the specification leaves open | [opentelemetry-configuration](https://github.com/open-telemetry/opentelemetry-configuration) |
| What other React Native SDKs do | [Sentry](https://github.com/getsentry/sentry-react-native), [Embrace](https://github.com/embrace-io/embrace-react-native-sdk), [Datadog](https://github.com/DataDog/dd-sdk-reactnative) |

1. Search the source at the version we pin and at the latest release. Docs miss `internal` classes and new options.
2. Compile it and run it in a release build of the example app.
3. When it fails or costs too much, find the cause in its source and try every public option that touches it. Only then is it
   rejected.
4. Take the first that works: upstream with options, upstream with a thin adapter, upstream with a patch in `patches/`, the
   smallest copy of upstream code with its license, our own code.

A new dependency is fine when we use its code. Names, defaults, ID formats and span parenting follow upstream, and mean the
same in JS, Kotlin and Swift.

The public API takes the shape OpenTelemetry documents. A proposal or PR that changes it names the specification page
it follows, and shows a usage example of ours next to the OpenTelemetry, Sentry, Embrace and Datadog ones.

Every proposal, and the Evidence section of every PR, has this table, with one row per platform:

| Platform | Upstream code used | Code we wrote | Upstream symbol and options tried instead, with the output that rules them out |
| --- | --- | --- | --- |

## Review

The author reads these. A PR and a hand-back name the changed ones first, with what to decide in each:

- **Public API:** what the `exports` in `package.json` lead to, `src/sdk/config.ts`, `src/native/Otel.nitro.ts`,
  the `RNOtel` and `RNOtelConfig` files (Kotlin and Swift), `metro/index.js`, `app.plugin.js`.
- **`README.md`.**
- **Where we depend on others:** new dependencies, `patches/`, `src/context/patch.ts`, and code that wraps React Native's internals.
- **Expected files** (`tests/expected/`), new or changed.

A fresh agent reviews the rest before the author sees it. Nobody reads `nitrogen/` and lockfiles.

Show each new or changed expected file as a Mermaid tree, never as JSON: one box per span or log record, an arrow from parent
to child, and in each box the attributes the PR is about. Use the names and parents in the file, and leave out times: most
are pinned.

```mermaid
flowchart LR
  press["app.widget.click<br/>app.widget.name = Save order"] --> in_handler
  press --> after_await
  after_press
```

## Checks

Set up a new worktree once: `export PATH="$HOME/.bun/bin:$PATH"`, then `bun install --frozen-lockfile`.

1. **After every edit:** `bun run check`.
2. **When a piece works:** `bun run e2e:<target> --grep=<scenario>` for the scenarios it affects, on one target it changes.
   It rebuilds the package and the app, waits for other e2e runs on this machine, then tests. `bunx e2e run` alone tests
   the last build, so it passes on broken code.
3. **For every new test:** break the change, run the same command and see that test fail. Restore the change and run it again.
4. **Once, when the code is final** (after cleanup, review and rebase): the full suite for every target in the table. If
   shipped code changes after that, run it again.
5. **On the PR:** every CI job is green. CI runs all five targets, and `main` requires them. A PR that changes only `.md` files and
   `docs/` skips them.

| Changed | Targets |
| --- | --- |
| `*.web.ts` only | `web` |
| `android/` only | `android-bare` |
| `ios/` only | `ios-bare` |
| anything else that ships or that the example apps use | `web`, `android-bare`, `ios-bare` (`bun run e2e` runs them side by side) |
| `example-expo/`, `app.plugin.js`, `metro/`, or a scenario that only Expo runs | also `android-expo`, `ios-expo` |
| `android/consumer-rules.pro` | also `android-expo` |
| `example/backends/`, `tests/expected/` | also `bun run test:backends` (needs Docker, no device, and waits for a running demo) |
| what is sent or how: exporters, `package.json` dependencies, native cores | also `bun run test:otlp` after e2e (needs Docker) |
| docs only | none |

Create your own simulator or emulator, pass it as `E2E_IOS_DEVICE` or `E2E_ANDROID_DEVICE`, and delete it when done. Other
sessions own the ones already booted.

| Result | Meaning and next step |
| --- | --- |
| exit 0 and the scenario is listed as passed | valid for that target only; a skipped scenario proves nothing |
| `strictly deep-equal`, then `+ actual - expected` | the SDK is wrong: fix the code. The expected file changes only when the intended output changed, and the author reviews it |
| exit 3, or only `xcrun` and action timeouts | the device or the port: read the first error, fix it, run again. It says nothing about the code |
| `codegen:check` fails | generated code changed: commit `nitrogen/` |
| `the npm package has everything an app needs and no tests` fails | `lib/` is stale: `bun run prepare` |
| a red CI job | check the base branch. If it is red too, find its first red commit and fix that first |

Never get to green with a skip, a retry, a longer timeout, a removed target or an edited expected file.

Report one line per target: the command, passed, failed and skipped counts, and the targets you didn't run.

## Demo

When the author asks to see a feature work, show it as an app developer would look for it: the example app sends real telemetry, and
the backends answer the author's question. A demo shows, e2e proves: it never replaces a check.

1. **Start the backends** in the background: `bun run backends`. It needs Docker: if it is missing, ask the author before installing it.
   It holds port 4318 and the e2e lock, so it waits for a running e2e and blocks the next one. Ready when `curl localhost:3200/ready` and
   `curl localhost:3000/api/health` answer 200; Grafana downloads its plugins first.
2. **Start the example app without test mode**, or every run has the same IDs. Only on web, because the Android and iOS
   apps export deltas only in test mode:
   `bun run prepare`, `bun install --cwd example-expo --frozen-lockfile`, then `bun run --cwd example-expo web:e2e` in the background,
   and open http://localhost:4173?temporality=delta: the backends add up deltas, and totals of several launches would replace each other.
3. **Do what the user of the app would do.** Each button runs the scenario of that name. `press-throws-web` is a good first one: it
   shows a button, and pressing that throws an error. Pick the scenario that matches the question. Spans a scenario starts with `at()`
   are dated 1 January 2026, so only their trace ID finds them.
4. **Ask the backends the author's question**, starting from what a developer knows, such as an error message. Take the next ID
   from each answer, never from the app or the test:

   | Question | Request |
   | --- | --- |
   | Which errors happened? | `curl localhost:9428/select/logsql/query -d 'query=event_name:="exception"'` |
   | What else happened in that session? | the same with `"session.id":="<session.id>"` |
   | Which action caused it? | `curl localhost:3200/api/v2/traces/<trace_id>` |
   | Which traces does the session have? | `curl -G localhost:3200/api/search --data-urlencode 'q={ span.session.id = "<session.id>" }' -d limit=500`, up to a minute later |
   | What does the metric say? | `curl localhost:9090/api/v1/query -d 'query=last_over_time(<metric>[1d])'`, up to 15 s later |

5. **Open each answer in Grafana and take a screenshot of it**, and one of the app. Go from the error to its trace the way a developer
   does: open the log line and click **Open the trace**. Without a browser tool, use the `playwright-core` that `@e2e-dev/web` installs.
   Every link is `http://localhost:3000/explore?schemaVersion=1&panes=<panes>`, where `<panes>` is this JSON, URL-encoded:

   ```json
   {"a":{"datasource":"<uid>","queries":[{"refId":"A",<query>}],"range":{"from":"now-1h","to":"now"}}}
   ```

   | Answer | `<uid>` | `<query>` |
   | --- | --- | --- |
   | logs | `logs` | `"queryType":"instant","expr":"<query> \| format \"<exception.type>: <exception.message>\" as _msg"`; `format` picks the attributes that answer the question, because an event has no message of its own |
   | trace, or the traces of a session | `traces` | `"queryType":"traceql","limit":500,"query":"<trace_id>"`, or the session query from step 4 |
   | metric | `metrics` | `"instant":true,"expr":"<query>"`, with the query from step 4 |

Hand back, in this order: the author's question and its answer in one sentence; then for each step the question, the screenshot and
the link; then what the demo did not show. Read every screenshot before you send it: the answer must be visible in it. The links work
while the backends run. Stop them when the author is done or an e2e run needs the port, and say so:
`docker compose -f example/backends/docker-compose.yaml down`.
