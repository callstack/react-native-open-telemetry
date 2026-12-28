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

## Scope

- Every proposal says what Sentry, Embrace and Datadog do, and defaults to the smallest version they ship that the
  specification allows. Anything beyond that is a separate decision.
- File extra features and edge cases in the Beta milestone, with Priority P2 on the
  [project board](https://github.com/orgs/callstack/projects/13), and name them in one line. Ask only if they block the
  release. Lost data, wrong output and crashes aren't edge cases: fix them, or ask when they're outside the task.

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
5. **On the PR:** every CI job is green. CI runs all five targets, and `main` requires them.

| Changed | Targets |
| --- | --- |
| `*.web.ts` only | `web` |
| `android/` only | `android-bare` |
| `ios/` only | `ios-bare` |
| anything else that ships or that the example apps use | `web`, `android-bare`, `ios-bare` (`bun run e2e` runs them side by side) |
| `example-expo/`, `app.plugin.js`, `metro/`, or a scenario that only Expo runs | also `android-expo`, `ios-expo` |
| `android/consumer-rules.pro` | also `android-expo` |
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
