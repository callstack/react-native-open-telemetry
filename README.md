# react-native-open-telemetry

> [!IMPORTANT]
> `main` is the unreleased v1, and this page describes it. npm still serves 0.2.0, which has a different API: see the [0.2.0 docs](https://github.com/callstack/react-native-open-telemetry/tree/v0.2.0#readme).

**React Native telemetry without lock-in.** Send to any OTLP compliant backend, including [vendors](https://opentelemetry.io/ecosystem/vendors/).

- **OpenTelemetry** is a collection of APIs, SDKs, and tools developed by [OpenTelemetry](https://github.com/open-telemetry) to instrument, generate, collect, and export telemetry data. See [What is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/) for more information.
- **react-native-open-telemetry** is a library that allows you to easily use **OpenTelemetry's** JS and Native bindings in React Native, on Android, iOS and web.

## Usage

Start the SDK, and list what it should record for you:

```ts
// telemetry.ts, imported first in index.js
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { NetworkInstrumentation } from 'react-native-open-telemetry/network';
import { UserActionInstrumentation } from 'react-native-open-telemetry/user-action';

startReactNativeSdk({
  serviceName: 'my-shop',
  instrumentations: [
    new UserActionInstrumentation(),
    new NetworkInstrumentation(),
  ],
  exportConfig: {
    traces: {
      url: 'https://my-collector.com:4318/v1/traces',
    },
  },
});
```

Requests get their spans from the SDK. Add your own around the work it can't see:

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

A press on **Pay** gives you this:

![The trace of a press on Pay: checkout applies the discounts, waits for a POST request to /orders, and then saves the receipt](docs/images/trace.svg)

**[Set it up in your app →](docs/setup.md)**

## APIs

### Core

**The core is OpenTelemetry itself.** We ship its SDKs for [JS](https://github.com/open-telemetry/opentelemetry-js), [Java and Kotlin](https://github.com/open-telemetry/opentelemetry-java) and [Swift](https://github.com/open-telemetry/opentelemetry-swift), and connect them so one trace can run through JS and native code. You use OpenTelemetry's own API, so [its docs](https://opentelemetry.io/docs/) apply here too:

![Your code and the instrumentations send traces, metrics and logs to the OpenTelemetry SDKs for JS, Java and Swift, which send them to any backend over OTLP](docs/images/layers.svg)

- [Traces](docs/core/traces.md)
- [Metrics](docs/core/metrics.md)
- [Logs](docs/core/logs.md)
- [Sessions and users](docs/core/sessions.md)
- [Sampling and processing](docs/core/processing.md)
- [Privacy and offline](docs/core/privacy-and-offline.md)

### Instrumentations

They record what happens in your app, so you don't have to. Many come from OpenTelemetry too, such as [opentelemetry-android](https://github.com/open-telemetry/opentelemetry-android) and [opentelemetry-browser](https://github.com/open-telemetry/opentelemetry-browser). You choose which ones run:

- [Requests](docs/instrumentations/network.md)
- [JS errors](docs/instrumentations/errors.md)
- [Native crashes](docs/instrumentations/crashes.md)
- [App freezes](docs/instrumentations/app-freezes.md)
- [App start](docs/instrumentations/app-start.md)
- [Foreground and background](docs/instrumentations/lifecycle.md)
- [Sessions](docs/core/sessions.md#sessions)
- [Navigation](docs/instrumentations/navigation.md)
- [Presses](docs/instrumentations/user-actions.md)
- [Renders](docs/instrumentations/render.md)

See [all instrumentations](docs/instrumentations/README.md) for the platforms each one supports.

## Contributing

See the [contributing guide](CONTRIBUTING.md).

## License

MIT
