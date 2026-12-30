# Navigation

`NavigationInstrumentation` records a `navigation` span each time the focused screen changes, from the navigation action to the new screen being rendered and focused (transition animations are not included). It also sets `app.screen.name` as a global attribute, so every later JS and native span carries the current screen. The previous screen is in `com.callstack.navigation.previous_screen`.

Like any OpenTelemetry span, it is a child of the active span: with React Navigation, open a screen from inside a press span and both are in one trace. With no active span, it starts its own trace. Expo Router (SDK 58) always starts a new trace, see [Known limitations](#known-limitations).

Add it to `instrumentations`, then register the navigation container's ref:

```ts
// telemetry.ts, imported first in index.js
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { NavigationInstrumentation } from 'react-native-open-telemetry/navigation';

export const navigation = new NavigationInstrumentation();
startReactNativeSdk({
  instrumentations: [navigation],
  // … serviceName and exportConfig
});
```

Apps that don't import `react-native-open-telemetry/navigation` bundle none of it, and it never imports a navigation library.

**React Navigation**

```tsx
import { useEffect } from 'react';
import {
  NavigationContainer,
  useNavigationContainerRef,
} from '@react-navigation/native';
import { navigation } from './telemetry';

function App() {
  const ref = useNavigationContainerRef();
  useEffect(() => navigation.registerNavigationContainer(ref), [ref]);
  return <NavigationContainer ref={ref}>{/* navigators */}</NavigationContainer>;
}
```

**Expo Router** (`app/_layout.tsx`)

```tsx
import { useEffect } from 'react';
import {
  Stack,
  unstable_enablePerformanceIntegration,
  useNavigationContainerRef,
} from 'expo-router';
import { navigation } from '../telemetry';

unstable_enablePerformanceIntegration();

export default function Layout() {
  const ref = useNavigationContainerRef();
  useEffect(() => navigation.registerNavigationContainer(ref), [ref]);
  return <Stack />;
}
```

From SDK 58, Expo Router reports when a navigation started only through this experimental integration. Without it, navigation spans have no duration.

With [presses](user-actions.md) and [requests](network.md) on too, a press that opens a screen with React Navigation gives this trace:

![A press on Open order, with the navigation span to the Details screen and the request that screen made](../images/navigation.svg)

The screen name is the path of route names, never param values: `Details`, `Main/Details`, `users/[id]`.

## Built on

`app.screen.name` is one of OpenTelemetry's [app attributes](https://github.com/open-telemetry/semantic-conventions-client-side/blob/main/docs/attributes/app.md).

## Known limitations

* **Expo Router** (SDK 58) queues navigations in React state and runs them later, so the active span is lost: the `navigation` span and the new screen's first spans start new traces, even when a press span opened the screen. To see one flow together, search by `session.id`; in a Grafana dashboard, query each trace in one Traces panel and add the Merge transformation. If you sample, use `session.sampleRatio` instead of `traceRatio`, so related traces are kept or dropped together.
* **React Navigation**: when a screen is opened from inside an effect (such as a redirect in `useEffect`), spans started in the new screen's first effects still carry the previous `app.screen.name`. Opening it from a press or after an `await` is not affected.
