# App start

How long do people wait for your app? `AppStartInstrumentation` measures the native part for you. Only you know when *your* app is ready, so you say when:

```ts
import { markAppReady } from 'react-native-open-telemetry';

markAppReady();
```

Call it once people can use your first screen, not while rendering. Two common places:

```tsx
function HomeScreen() {
  useLayoutEffect(markAppReady, []); // the first screen is laid out
}
```

```ts
await restoreSession();
SplashScreen.hide();
markAppReady(); // everything the app waited for is done
```

Only the first call after the SDK has started counts, also when the JS reloads (after an over-the-air update, for example). So several screens can call it when any of them can open first.

| Span | Starts when | Ends when | You write |
| --- | --- | --- | --- |
| `app.start` (iOS) | the process starts | the first native frame is drawn | nothing |
| `AppStart` (Android) | the SDK starts | the activity has resumed | nothing |
| `js.bundle` (Android and iOS) | React Native starts running your JS bundle | its top-level code has run once, **before** React renders anything | `markAppReady()` |
| `app.ready`, the total | the process starts | you call `markAppReady()` | `markAppReady()` |

![app.start covers the native start, js.bundle the loading of your JS, and app.ready the whole wait until you call markAppReady](../images/app-start.svg)

On iOS, `app.start` also has child spans for its own phases, which this picture leaves out.

For the native spans, [start the SDK in native code](../setup.md#start-in-native-code-recommended) and list `AppStartInstrumentation` there.

`markAppReady()` records nothing when nobody waited for the whole start: the app has been in the background since, it was started there (by a push notification, for example), or it started more than 60 seconds ago. On web, the start is the page load, and a hidden tab counts as the background.

**Reading the numbers**

* **Chart the total.** It means the same on Android and iOS. The native spans don't, because they end at different points.
* **Use the other spans to see where the time went.** A gap in the trace is time too: before `js.bundle` React Native is starting its JS engine, after it React is rendering your screen.
* **`js.bundle` can be short.** React Native CLI apps load most modules during the first render (`inlineRequires`), so that time comes after `js.bundle`; Expo apps load them inside it.
* **Don't add them up.** They overlap.

`app.start` and `AppStart` are OpenTelemetry's names. It has none for `js.bundle` and `app.ready`, so those are ours.

**Your own spans.** `getAppStart()` returns when the process started and the native span to use as a parent, or `undefined` in the cases above:

```ts
const { startTime, context } = getAppStart() ?? {};
if (startTime) tracer.startSpan('home.data_loaded', { startTime }, context).end();
```

**Cold and warm starts** are labelled by OpenTelemetry, and mean different things per platform:

| | New process | Back from the background |
| --- | --- | --- |
| **Android** (`start.type`) | always `cold` | `AppStart` span, `hot`, or `warm` if Android had closed the activity |
| **iOS** (`app.start.type`) | `cold` if the app's code had to be read from disk, otherwise `warm`; `prewarmed` if iOS started the app ahead of time | `app.resume` span |

## Built on

- **Android:** the [activity instrumentation](https://github.com/open-telemetry/opentelemetry-android/tree/main/instrumentation/activity) of opentelemetry-android
- **iOS:** the [app launch instrumentation](https://github.com/open-telemetry/opentelemetry-swift/tree/main/Sources/Instrumentation/AppLaunch) of opentelemetry-swift

## Known limitations

* The native spans need the SDK to be started in native code. Started from JS, `app.ready` still has the real start time, and starts its own trace. On Android it then can't tell that a push started the app shortly before someone opened it, so those starts look too long. Android records no `AppStart` when a push started the app, or for a return once the app has opened a second activity (an image picker or a login screen from a library, for example), and on a return its `app.screen.name` is the activity, not your screen. On iOS, OpenTelemetry's app start uses the provider registered with `OpenTelemetry.registerTracerProvider`: the SDK registers itself, and with a provider of your own there are no native spans from this SDK.
