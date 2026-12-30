# Requests

`NetworkInstrumentation` records a client span per request and adds trace headers to it.

```ts
import { startReactNativeSdk } from 'react-native-open-telemetry';
import { NetworkInstrumentation } from 'react-native-open-telemetry/network';

startReactNativeSdk({
  instrumentations: [new NetworkInstrumentation()],
  // … serviceName and exportConfig
});

fetch('https://api.my-app.com/orders');
```

When your server uses OpenTelemetry too, its work joins the same trace. On web, first list a server on another origin in [`propagateTraceHeaderCorsUrls`](#choose-which-requests-are-traced).

![A GET request to /orders as a span with its method, URL and status code, and the span of the server that handled it inside](../images/requests.svg)

## Choose which requests are traced

* **`ignoreUrls`**: requests to these URLs create no span and carry no trace headers.
* **`propagateTraceHeaderCorsUrls`**: only these URLs receive the trace headers, which are `traceparent`, and `baggage` when your code has set some. Without this list, on Android and iOS every URL receives them: list your own servers to keep trace IDs away from third parties. On web, the page's own origin always receives them, and any other URL only when listed.

Set both where the SDK starts. After a native start, the values from JS are ignored.

```kt
RNOtel.start(this) {
    ignoreUrls = listOf("*/health")
    propagateTraceHeaderCorsUrls = listOf("https://api.my-app.com/*")
}
```

```swift
RNOtel.start { c in
  c.ignoreUrls = ["*/health"]
  c.propagateTraceHeaderCorsUrls = ["https://api.my-app.com/*"]
}
```

```ts
startReactNativeSdk({
  ignoreUrls: ['*/health'],
  propagateTraceHeaderCorsUrls: ['https://api.my-app.com/*'],
});
```

An entry must match the whole URL, and `*` stands for any characters, `/` included. The export URLs are never traced.

## Send data with your requests

**Baggage** is data your servers receive with each request, such as a tenant. Set it with OpenTelemetry's [Baggage API](https://opentelemetry.io/docs/concepts/signals/baggage/):

```ts
import { context, propagation } from '@opentelemetry/api';

const baggage = propagation.createBaggage({
  tenant: {
    value: 'acme',
  },
});
context.with(propagation.setBaggage(context.active(), baggage), () =>
  fetch('https://api.my-app.com/orders'),
);
```

`propagators` changes which headers JS requests carry. It takes OpenTelemetry's [propagators](https://opentelemetry.io/docs/specs/otel/context/api-propagators/) and replaces the default, Trace Context and Baggage. This one sends no baggage; an empty list sends no headers at all:

```ts
import { W3CTraceContextPropagator } from '@opentelemetry/core';

startReactNativeSdk({
  propagators: [new W3CTraceContextPropagator()],
});
```

For requests made by native code, set it in `RNOtel.start`:

```kt
RNOtel.start(this) {
    propagators = ContextPropagators.create(
        W3CTraceContextPropagator.getInstance(),
    )
}
```

```swift
RNOtel.start { c in
  var propagators = DefaultContextPropagators()
  propagators.addTextMapPropagator(textFormat: W3CTraceContextPropagator())
  c.propagators = propagators
}
```

In Swift this also replaces the propagators registered with `OpenTelemetry.registerPropagators`. For more than one, use `DefaultContextPropagators(textPropagators:baggagePropagator:)`, because a second `addTextMapPropagator` has no effect.

## Requests made by native code

On iOS, `NetworkInstrumentation` in Swift covers `URLSession`: nothing to wrap, and requests of third-party SDKs are included, so set `ignoreUrls` and `propagateTraceHeaderCorsUrls` if you don't want them. The request is a child of the active span:

```swift
try await RNOtel.tracer("payments").spanBuilder(spanName: "pay").withActiveSpan { _ in
  try await URLSession.shared.data(for: request)
}
```

For work started from JS, add `.setParent(context)` with the context from `RNOtel.contextFrom(traceparent:)`. `<Image>` loads are not traced, and a background `URLSession` transfer loses its span if the app is terminated before it finishes.

On Android you wrap the client. `RNOtel.callFactory` returns an OkHttp `Call.Factory`, which Retrofit accepts too:

```kt
val http = RNOtel.callFactory(OkHttpClient())
http.newCall(request).enqueue(callback)
```

The request is a child of the span that is current where `newCall` runs. For work started from JS, make its context current with `RNOtel.contextFrom(traceparent).makeCurrent().use { … }`. React Native's and Expo's own clients are left alone: their JS requests are already traced, and their images and WebSockets are not.

## Built on

- **JS and web:** `fetch` and `XMLHttpRequest` from [opentelemetry-browser](https://github.com/open-telemetry/opentelemetry-browser/tree/main/packages/instrumentation)
- **Android:** [OkHttp](https://github.com/open-telemetry/opentelemetry-java-instrumentation/tree/main/instrumentation/okhttp/okhttp-3.0/library) from opentelemetry-java-instrumentation
- **iOS:** [URLSession](https://github.com/open-telemetry/opentelemetry-swift/tree/main/Sources/Instrumentation/URLSession) from opentelemetry-swift
- **Names:** OpenTelemetry's [HTTP conventions](https://opentelemetry.io/docs/specs/semconv/http/http-spans/)
