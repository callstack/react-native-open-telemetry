# Readable stack traces

In a release build on Android and iOS, a JS stack trace has addresses in the bundle instead of files and lines: `parsePrice (address at index.android.bundle:1:624487)`. The source map of that exact bundle turns it into `price.ts:6`. Give each bundle an ID, and every error tells you which source map to use.

![A stack trace with bundle addresses, and the same one with file names and line numbers](images/stack-traces.svg)

**1. Give the bundle an ID.** Run this before every release build and every over-the-air update:

```sh
node -p "'module.exports = ' + JSON.stringify(crypto.randomUUID())" > bundle-id.js
```

Commit the file once, so the app also runs in development. Set the ID in `telemetry.ts`, before `startReactNativeSdk`:

```ts
// telemetry.ts
import { setGlobalAttributes, startReactNativeSdk } from 'react-native-open-telemetry';
import bundleId from './bundle-id';

setGlobalAttributes({ 'app.debug.source_map_uuid': bundleId });
```

`setGlobalAttributes` puts it on every later span and log, errors included. Don't use the native `resourceAttributes` for it: an over-the-air update replaces the bundle, but not the native code.

**2. Keep the source map.** Android writes one by default. For iOS, add this line to `ios/.xcode.env`:

```sh
export SOURCEMAP_FILE="$PROJECT_DIR/main.jsbundle.map"
```

If Expo generates your `ios` folder, set the environment variable `SOURCEMAP_FILE=ios/main.jsbundle.map` for the build instead.

After the build, on the same machine, save the source map in a folder named after the ID. Next to it goes a small file that points to it, with the bundle's name as it appears in the stack trace. Then upload `source-maps` to your storage.

```sh
DIR=source-maps/$(node -p "require('./bundle-id')") && mkdir -p $DIR

# Android
cp android/app/build/generated/sourcemaps/react/release/index.android.bundle.map $DIR
echo '//# sourceMappingURL=index.android.bundle.map' > $DIR/index.android.bundle

# iOS
cp ios/main.jsbundle.map $DIR
echo '//# sourceMappingURL=main.jsbundle.map' > $DIR/main.jsbundle
```

**Expo Updates** names a downloaded bundle after its MD5 hash. After `eas update`, save the source maps from `dist` instead:

```sh
DIR=source-maps/$(node -p "require('./bundle-id')") && mkdir -p $DIR

for bundle in $(find dist/_expo/static/js -name '*.hbc'); do
  hash=$(openssl md5 -r $bundle | cut -d' ' -f1)
  cp $bundle.map $DIR
  echo "//# sourceMappingURL=$(basename $bundle).map" | tee $DIR/$hash $DIR/$hash.bundle
done
```

**3. Read a stack trace.** By hand, save it to a file and use the source map from the folder named after its `app.debug.source_map_uuid`:

```sh
npx metro-symbolicate source-maps/<id>/index.android.bundle.map < stacktrace.txt
```

Or let your Collector do it before the error reaches your backend, with [`groupbyattrs`](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/processor/groupbyattrsprocessor) and Honeycomb's open-source [`source_map_symbolicator`](https://github.com/honeycombio/opentelemetry-collector-symbolicator), which can also read source maps from S3 or Google Cloud Storage. The [Honeycomb Collector distribution](https://github.com/honeycombio/honeycomb-collector-distro) has both and works with any backend.

```yaml
processors:
  groupbyattrs:
    keys: [app.debug.source_map_uuid]
  source_map_symbolicator:
    local_source_maps:
      path: /source-maps

service:
  pipelines:
    logs:
      processors: [groupbyattrs, source_map_symbolicator]
```

Keep the order: `groupbyattrs` moves the ID to the resource, the only place `source_map_symbolicator` reads it. Add both to the `traces` pipeline too, for errors recorded on spans.

The original stack trace stays in `exception.stacktrace.original`. Read it there for [native Android crashes](instrumentations/crashes.md), which the processor shortens, and for function names in Expo updates, which their source maps don't have.
