# Logs

> **OpenTelemetry docs:** [What are logs?](https://opentelemetry.io/docs/concepts/signals/logs/) · [Java and Kotlin](https://opentelemetry.io/docs/languages/java/api/) · [Swift](https://opentelemetry.io/docs/languages/swift/instrumentation/) · [Specification](https://opentelemetry.io/docs/specs/otel/logs/api/)

With a `logs` url set, send any log record with OpenTelemetry's own [Logging API](https://opentelemetry.io/docs/specs/otel/logs/api/). [Sampling](processing.md#sampling) doesn't apply: every session exports its logs.

```ts
import { logs, SeverityNumber, trace } from '@opentelemetry/api';
import { wrapTracer } from '@opentelemetry/api/experimental';
import { postOrder, type Order } from './orders';

const tracer = wrapTracer(trace.getTracer('shop.checkout'));
const logger = logs.getLogger('shop.checkout', '1.0.0');

const saveOrder = (order: Order) =>
  tracer.withActiveSpan('save-order', async () => {
    await postOrder(order);

    logger.emit({
      body: 'order saved',
      severityNumber: SeverityNumber.INFO,
      attributes: {
        'order.id': order.id,
      },
    });
  });
```

The log belongs to the span it was created in. With [requests](../instrumentations/network.md) on, the request is there too:

![A save-order span with a request inside it, and the log record order saved at its end, with its severity and order.id](../images/logs.svg)

Native code logs the same way, next to [`RNOtel.tracer`](traces.md#connect-js-and-native-spans):

```kt
RNOtel.logger("shop.native").logRecordBuilder()
  .setSeverity(Severity.INFO)
  .setBody("saved")
  .emit()
```

```swift
RNOtel.logger("shop.native").logRecordBuilder()
  .setSeverity(.info)
  .setBody(.string("saved"))
  .emit()
```

Every record you emit carries `session.id` and your [global attributes](sessions.md#users-and-other-global-attributes), and one created inside a span carries that span's trace ID, so a backend can jump from the log to the work that caused it. An attribute set on the record wins over a global one with the same name.

* **In native code, start the SDK first.** A logger requested before `RNOtel.start` never records. A JS logger can be requested earlier and records once `startReactNativeSdk()` has run.
* **On Android and iOS, put nested data in the `body`.** An attribute must be a string, number, boolean or an array of one of them; others are dropped. A body can be anything JSON can hold, except that iOS drops `null` inside it.
* **iOS replaces `severityText`** with the name of the `severityNumber`, because opentelemetry-swift has no field for it.
