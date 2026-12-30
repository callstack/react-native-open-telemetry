# Presses

`UserActionInstrumentation` starts a trace for every press and long press. Requests, navigations and spans started by `onPress` or `onLongPress`, also after an `await`, are part of it. The exception is Expo Router, whose [navigations start their own trace](navigation.md#known-limitations). Components rendered before the SDK starts are not covered.

```ts
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { UserActionInstrumentation } from 'react-native-open-telemetry/user-action';

startReactNativeSdk({
  instrumentations: [new UserActionInstrumentation()],
  // … serviceName and exportConfig
});
```

```tsx
// OrderRow.tsx
import { Pressable, Text } from 'react-native';
import { archiveOrder, reorder, type Order } from './orders';

export function OrderRow({ order }: { order: Order }) {
  return (
    <Pressable
      accessibilityLabel="Order"
      onPress={() => reorder(order)}
      onLongPress={() => archiveOrder(order)}
    >
      <Text>{order.title}</Text>
    </Pressable>
  );
}
```

With [requests](network.md) on too, a press and a long press each give a trace with the request its handler made:

![Two traces: app.widget.click on Order with a POST request inside it, and app.widget.longpress on Order with a DELETE request inside it](../images/presses.svg)

The `app.widget.click` span starts when the finger leaves the screen, `app.widget.longpress` when the hold completes. Both end when the handler returns, so they also show how long a busy JS thread kept the user waiting. Work that the handler awaits is in its child spans. When the handler throws, the span has the status `ERROR`. An `async` handler rejects after its span has ended, so that span keeps its status.

`app.widget.id` is the `testID`. `app.widget.name` is the `accessibilityLabel`. Components without one have no name, also a `Button` with a `title`, unless you also record their visible text:

```ts
new UserActionInstrumentation({ captureWidgetText: true });
```

That is all the text inside the component, so it can be long and contain personal data, such as a row with a person's name. If your accessibility labels contain personal data too, turn names off, visible text included, with `captureWidgetName: false`.

It covers `Pressable`, `Button`, the `Touchable*` components and `Text`, also inside libraries that use them. Taps that focus a `TextInput` are not recorded.

## Built on

The names are OpenTelemetry's [app conventions](https://github.com/open-telemetry/semantic-conventions-client-side/blob/main/docs/events/app.md#appwidgetclick).

## Known limitations

* `react-native-gesture-handler` buttons and, on web, `<Text onPress>` are not traced.
