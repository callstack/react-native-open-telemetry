# Traces

> **OpenTelemetry docs:** [What is a trace?](https://opentelemetry.io/docs/concepts/signals/traces/) · [JS](https://opentelemetry.io/docs/languages/js/instrumentation/) · [Java and Kotlin](https://opentelemetry.io/docs/languages/java/api/) · [Swift](https://opentelemetry.io/docs/languages/swift/instrumentation/) · [Specification](https://opentelemetry.io/docs/specs/otel/trace/api/)

A trace shows one flow, such as a press and everything it caused, as a tree of spans. A span is one piece of work, with its start and end. Traces are exported once you set a [`traces` url](../setup.md#export-settings).

## Trace your own code

Create spans with OpenTelemetry's own [Trace API](https://opentelemetry.io/docs/specs/otel/trace/api/). `withActiveSpan` runs your function in a span and returns its result. The span ends when the function returns or its promise settles, and an error is recorded on it before it is thrown again.

```tsx
// CheckoutScreen.tsx
import { Button } from 'react-native';
import { trace } from '@opentelemetry/api';
import { wrapTracer } from '@opentelemetry/api/experimental';
import { applyDiscounts, type Cart } from './cart';
import { saveReceipt } from './receipts';

const tracer = wrapTracer(trace.getTracer('checkout'));

const checkout = (cart: Cart) =>
  tracer.withActiveSpan('checkout', async () => {
    const order = tracer.withActiveSpan('apply-discounts', () => applyDiscounts(cart));

    const response = await fetch('https://api.my-shop.com/orders', {
      method: 'POST',
      body: JSON.stringify(order),
    });
    const receipt = await response.json();

    await tracer.withActiveSpan('save-receipt', () => saveReceipt(receipt));
  });

export function CheckoutScreen({ cart }: { cart: Cart }) {
  return <Button title="Pay" accessibilityLabel="Pay" onPress={() => checkout(cart)} />;
}
```

Spans nest the way your functions call each other, also after an `await`, in promises and timers such as `setTimeout`, and when they run at the same time. With [presses](../instrumentations/user-actions.md) and [requests](../instrumentations/network.md) on, a press on **Pay** gives this trace:

![The trace of a press on Pay: checkout applies the discounts, waits for a POST request to /orders, and then saves the receipt](../images/trace.svg)

The press span ends when `onPress` returns, here at the first `await`, so it shows how long `apply-discounts` kept the JS thread busy. The work it started goes on after it.

It works the same in an effect, a transition or a React action:

```ts
useEffect(() => {
  loadOrders(); // with React Navigation, its spans belong to the press that opened this screen
}, []);
```

Two cases differ, because React runs the effect later, outside your function:

- **State set after an `await`:** the effects it causes start a new trace.
- **Two spans that set state at the same moment:** React handles both updates together, so the effects of both belong to the first span.

OpenTelemetry still marks `withActiveSpan` as experimental, so a minor release may change it. The stable alternative is [`startActiveSpan`](https://opentelemetry.io/docs/languages/js/instrumentation/#create-spans), where you end the span and record errors yourself.

## Connect JS and native spans

Native code creates spans with `RNOtel.tracer`, which gives you a tracer of OpenTelemetry's [Java](https://opentelemetry.io/docs/languages/java/api/#tracerprovider) or [Swift](https://opentelemetry.io/docs/languages/swift/) API. To put them in the same trace as your JS spans, pass a W3C `traceparent` across your own native module. Parent the native span with `RNOtel.contextFrom(traceparent)`, or return `RNOtel.traceparentOf(span)` to JS to continue from native.

```ts
const uploadPhoto = (uri: string) =>
  tracer.withActiveSpan('upload-photo', async span => {
    const { traceId, spanId, traceFlags } = span.spanContext();
    const flags = traceFlags.toString(16).padStart(2, '0');

    const photo = await PhotoModule.resize(uri, `00-${traceId}-${spanId}-${flags}`);
    await postPhoto(photo);
  });
```

```kt
val span = RNOtel.tracer("photos")
    .spanBuilder("resize-photo")
    .setParent(RNOtel.contextFrom(traceparent))
    .startSpan()
// … resize the photo
span.end()
```

```swift
let builder = RNOtel.tracer("photos").spanBuilder(spanName: "resize-photo")
if let parent = RNOtel.contextFrom(traceparent: traceparent) {
  builder.setParent(parent)
}
let span = builder.startSpan()
// … resize the photo
span.end()
```

With [requests](../instrumentations/network.md) on, all of it is one trace:

![upload-photo in JS, with resize-photo in native code and then a POST request inside it](../images/js-and-native.svg)

## Known limitations

* Work batched through a shared queue (React's scheduler, debounce/throttle helpers) can get the wrong parent. Bind it yourself with `context.with(...)`.
* `setInterval` ticks start a new trace.
* **iOS** doesn't export span/link `flags`, `traceState`, or the scope `schemaUrl`, and times are rounded to ~240 ns. Both come from [opentelemetry-swift](https://github.com/open-telemetry/opentelemetry-swift).
