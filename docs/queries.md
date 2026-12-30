# Query your data

Any backend that accepts OTLP works. The queries here are for VictoriaLogs, Tempo and Prometheus, viewed in Grafana, and are tested.

[This Collector config](../example/backends/otel-collector-config.yaml) sends logs to VictoriaLogs, traces to Tempo and metrics to Prometheus. It adds up the counters and histograms of all devices, so export metrics as [deltas](core/metrics.md#delta-or-cumulative).

In Grafana, pick a data source and ask:

| To find | Data source | Query |
| --- | --- | --- |
| crashes; also `exception` and `device.anr` | VictoriaLogs | `event_name:="app.crash"` |
| all logs of a session | VictoriaLogs | `"session.id":="…"` |
| traces of a session | Tempo | `{ span.session.id = "…" }` |
| a counter, over all devices | Prometheus | `sum(last_over_time(cart_adds_total[1d]))` |

Open a log to follow it to its trace, or to the traces of its session.

## Share of sessions without a crash

List `SessionInstrumentation`, `CrashInstrumentation` and `ErrorsInstrumentation`, and ask VictoriaLogs with the query type **Instant**:

```
"os.name":* event_name:in("session.start", "app.crash", "exception")
  | stats count_uniq("session.id") sessions, count_uniq("session.id") if (severity_number:=21) crashed
  | math 1 - crashed / sessions as crash_free
```

`crash_free` goes from 0 to 1. Severity 21 is `FATAL`: a native crash, or a JS error that closed the app. `"os.name":*` leaves out web, where nothing closes the app. Native crashes are sent on the next launch, so the share of the last hours can still go down.
