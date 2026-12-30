# Contributing

Contributions are always welcome, no matter how large or small!

We want this community to be friendly and respectful to each other. Please follow it in all your interactions with the project. Before contributing, please read the [code of conduct](./CODE_OF_CONDUCT.md).

## Development workflow

This project is managed using [Bun](https://bun.sh/). It contains:

- The library package in the root directory.
- Example apps in `example/` (bare) and `example-expo/` (Expo).
- Tests of the whole SDK in `tests/`; unit tests sit next to their source.

To get started with the project, install required dependencies in the root directory:

```sh
bun install
```

The [example app](/example/) demonstrates usage of the library. You need to run it to test any changes you make.

It is configured to use the local version of the library, so any changes you make to the library's source code will be reflected in the example app. Changes to the library's JavaScript code will be reflected in the example app without a rebuild, but native code changes will require a rebuild of the example app.

If you want to use Android Studio or XCode to edit the native code, you can open the `example/android` or `example/ios` directories respectively in those editors. To edit the Objective-C or Swift files, open `example/ios/OpenTelemetryExample.xcworkspace` in XCode and find the source files at `Pods > Development Pods > react-native-open-telemetry`.

To edit the Java or Kotlin files, open `example/android` in Android studio and find the source files at `react-native-open-telemetry` under `Android`.

To work on the example app, navigate to the `/example` directory. From there you can use various commands to work with the project.

To start the packager:

```sh
bun run start
```

To run the example app on Android:

```sh
bun run android
```

To run the example app on iOS:

```sh
bun run ios
```

To confirm that the app is running with the new architecture, you can check the Metro logs for a message like this:

```sh
Running "OpenTelemetryExample" with {"fabric":true,"initialProps":{"concurrentRoot":true},"rootTag":1}
```

Note the `"fabric":true` and `"concurrentRoot":true` properties.

Before you push, run the typecheck, lint, codegen check and tests:

```sh
bun run check
```

See [tests/README.md](./tests/README.md) for device tests and how to add a test, and
[this oxlint doc](https://oxc.rs/docs/guide/usage/linter/automatic-fixes.html#automatic-fixes) for automatic fixes.

### See the telemetry of the example app

Run the OpenTelemetry Collector with Jaeger, which shows traces at http://localhost:16686:

```sh
docker compose -f example/collector/docker-compose.yaml up
```

Or run the [backends our tests use](example/backends/docker-compose.yaml), which also take logs and metrics: VictoriaLogs, Tempo and Prometheus, with Grafana at http://localhost:3000/explore. [Queries to try](docs/queries.md).

```sh
docker compose -f example/backends/docker-compose.yaml up
```

### Commit message convention

We follow the [conventional commits specification](https://www.conventionalcommits.org/en) for our commit messages:

- `fix`: bug fixes, e.g. fix crash due to deprecated method.
- `feat`: new features, e.g. add new method to the module.
- `refactor`: code refactor, e.g. migrate from class components to hooks.
- `docs`: changes into documentation, e.g. add usage example for the module..
- `test`: adding or updating tests, e.g. add integration tests using detox.
- `chore`: tooling changes, e.g. change CI config.

### Linting

We use [TypeScript](https://www.typescriptlang.org/) for type checking and [OXLint](https://oxc.rs/docs/guide/usage/linter.html) for linting and formatting the code.

### Publishing to npm

We use [changesets](https://github.com/changesets/changesets). Releases are manual:

1. Add a changeset (`bunx changeset`) in your PR.
2. To release, check that CI is green on `main`, then run `bun run version` on `main`
   (bumps `package.json` and writes `CHANGELOG.md`), review and commit it.
3. `bun run publish` (`changeset publish`) builds through `prepare` and publishes to npm.

### Scripts

The `package.json` file contains various scripts for common tasks:

- `bun i`: setup project by installing dependencies.
- `bun run check`: typecheck, lint, codegen check and tests.
- `bun run test`: tests only.
- `bun run codegen`: regenerate the Nitro code.
- `bun run e2e`: device and web tests, see [tests/README.md](./tests/README.md).

### Sending a pull request

> **Working on your first pull request?** You can learn how from this _free_ series: [How to Contribute to an Open Source Project on GitHub](https://app.egghead.io/playlists/how-to-contribute-to-an-open-source-project-on-github).

When you're sending a pull request:

- Prefer small pull requests focused on one change.
- Make sure `bun run check` passes.
- Review the documentation to make sure it looks good.
- Follow the pull request template when opening a pull request.
- For pull requests that change the API or implementation, discuss with maintainers first by opening an issue.
