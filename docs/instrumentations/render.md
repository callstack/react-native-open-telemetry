# Renders

`RenderProfiler` measures React renders with React itself. Each commit that renders a profiled subtree is one `app.component.render` span, `app.component.phase` is `mount` or `update`, and `app.component.changed_props` lists the keys of the wrapped element whose values changed (`app.component.name` only when you pass `name`).

```tsx
import { startReactNativeSdk } from 'react-native-open-telemetry';
import {
  RenderInstrumentation,
  RenderProfiler,
} from 'react-native-open-telemetry/render';
import { OrderList, type Order } from './orders';

startReactNativeSdk({
  instrumentations: [new RenderInstrumentation()],
  // … serviceName and exportConfig
});

function Checkout({ items }: { items: Order[] }) {
  return (
    <RenderProfiler name="Checkout">
      <OrderList items={items} />
    </RenderProfiler>
  );
}
```

With [presses](user-actions.md) on too, a press that changes `items` gives this trace:

![A press on Add, with an app.component.render span for Checkout: an update because items changed](../images/renders.svg)

Render spans parent through the ambient context: a render caused by a traced press nests under the press span. Renders whose context was lost, such as state set after an `await`, become roots of their own trace.

`minDurationMs` drops renders shorter than a threshold; the default is `16`, one frame, so the waterfall shows the slow parts. Pass `0` to record every render. `requireParent: true` drops the parentless roots.

Debug builds report with no setup. Release builds have React's profiler stripped from the renderer, so they need [@callstack/inspector](https://github.com/callstackincubator/inspector), Callstack's release profiling shim:

1. `npm install @callstack/inspector`
2. Import it first in your entry file: `import '@callstack/inspector';`
3. Wrap your Metro config: `module.exports = withInspector(config, true);` with `const { withInspector } = require('@callstack/inspector/metro');`

With [Re.Pack](../setup.md#repack), import `@callstack/inspector` right after `react-native-open-telemetry/setup`. In place of step 3, add the second plugin to `rspack.config.mjs`, so the bundle gets React's profiling renderer:

```js
import { rspack } from '@rspack/core';

plugins: [
  new Repack.RepackPlugin(),
  new rspack.NormalModuleReplacementPlugin(
    /implementations\/ReactFabric-prod(\.js)?$/,
    resource => {
      resource.request = resource.request.replace('-prod', '-profiling');
    },
  ),
],
```

Without that setup, release builds report nothing and the SDK warns once at first mount. With it, every render number is a profiling-build number, slightly inflated by the profiling renderer, like React's profiling builds on web. Web release builds have no equivalent yet and stay silent.

## Built on

React's own [`<Profiler>`](https://react.dev/reference/react/Profiler).
