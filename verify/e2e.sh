#!/bin/sh
set -eu
: "${1:?usage: bun run e2e <target…>, any of web, android-bare, android-expo, ios-bare, ios-expo}"
cd "$(dirname "$0")/.."
export OTEL_TEST_MODE=1

bun install --frozen-lockfile
bun verify
for target in "$@"; do
  case "$target" in
    *-expo | web) app=example-expo workspace=OpenTelemetryExpo ;;
    *) app=example workspace=OpenTelemetryExample ;;
  esac
  (
    cd "$app"
    bun install --frozen-lockfile
    case "$target" in *-expo) bun run prebuild --platform "${target%-expo}" ;; esac
    case "$target" in
      android-*)
        cd android
        ./gradlew :app:assembleRelease -PotelTestMode=true -PreactNativeArchitectures=arm64-v8a
        ;;
      ios-*)
        cd ios
        pod install
        xcodebuild -quiet -workspace "$workspace.xcworkspace" -scheme "$workspace" -configuration Release \
          -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build ARCHS=arm64 build
        ;;
    esac
  )
  E2E_TARGET="$target" bun verify --e2e e2e
done
