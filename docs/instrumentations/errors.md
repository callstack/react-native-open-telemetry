# JS errors

With `ErrorsInstrumentation` and a `logs` url, uncaught JS errors, render errors and unhandled promise rejections are exported as [`exception` log records](https://opentelemetry.io/docs/specs/semconv/exceptions/exceptions-logs/), whatever the sampling ratios are. An error thrown inside a span, including a press, carries that span's trace ID; so does a rejection, except on web. Your own `ErrorUtils` handler, the dev red box and `window.onerror` keep working.

```tsx
// PayButton.tsx
import { Button } from 'react-native';
import type { Cart } from './cart';

const checkout = (cart: Cart) => {
  if (cart.items.length === 0) throw new RangeError('The cart is empty');
};

export function PayButton({ cart }: { cart: Cart }) {
  return <Button title="Pay" accessibilityLabel="Pay" onPress={() => checkout(cart)} />;
}
```

With [presses](user-actions.md) on, the error leads you to the press that caused it:

![A press on Pay marked as failed, with the exception record it caused: RangeError, The cart is empty](../images/errors.svg)

On Android and iOS an uncaught error has the severity `FATAL`. A render error caught by an [error boundary](https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary) has the severity `ERROR`, and so does an unhandled rejection. On web, caught render errors [are not reported](#known-limitations).

## Report an error yourself

To report an error you caught, emit an `exception` record with the [Logging API](../core/logs.md):

```ts
import { logs, SeverityNumber } from '@opentelemetry/api';

const logger = logs.getLogger('shop.checkout', '1.0.0');

try {
  await api.charge(cart);
} catch (error) {
  logger.emit({
    eventName: 'exception',
    severityNumber: SeverityNumber.ERROR,
    exception: error,
  });
}
```

Don't throw the same error again afterwards: if nothing else catches it, the SDK reports it a second time.

## When an error is sent

On Android and iOS an uncaught error closes the app, so it is [stored](../core/privacy-and-offline.md#offline) and sent first, for up to 2 seconds. Without a connection in that time it is sent on the next launch.

Hermes has a single handler for unhandled rejections: if another SDK in your app tracks them too, only the one started last reports them.

Release builds need a source map to [show files and lines](../readable-stack-traces.md).

## Built on

On web, the errors instrumentation of [opentelemetry-browser](https://github.com/open-telemetry/opentelemetry-browser/tree/main/packages/instrumentation). The names are OpenTelemetry's [exception conventions](https://opentelemetry.io/docs/specs/semconv/exceptions/exceptions-logs/).

## Known limitations

* On web, a render error caught by an error boundary is not reported, because React only prints it to the console. [Report it yourself](#report-an-error-yourself) in your boundary's `componentDidCatch`, on web only: on Android and iOS it would be reported twice.
