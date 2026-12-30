import OpenTelemetryApi
import OpenTelemetrySdk
import ReactNativeOpenTelemetryCore
import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    startOtel()
    if testOption("crash-at-launch") != nil { abort() }
    return true
  }
}

func startOtel() {
  if testOption("start") == "later" { return }
  RNOtel.start { c in
    c.serviceName = "verify"
    c.serviceVersion = testOption("service-version")
    c.traceRatio = testOption("trace-ratio").flatMap(Double.init) ?? 1
    c.ignoreUrls = ["*/echo?ignored"]
    if let url = testOption("propagate-urls") { c.propagateTraceHeaderCorsUrls = [url] }
    if testOption("native-settings") == "on" { useNativeSettings(c) }
    if testOption("sampler") == "no-cold-start" { c.sampler = TestSampler { _, attributes in !attributes.keys.contains { $0.hasPrefix("app.start.") } } }
    if testOption("native-limits") == "on" { useNativeLimits(c) }
    c.session = .init(sampleRatio: testOption("session-sample-ratio").flatMap(Double.init) ?? 1)
    c.diskBuffering = .init(enabled: testOption("disk-buffering") != "off")
    let listed = testOption("instrumentations")?.split(separator: ",").map(String.init)
    c.instrumentations = [NetworkInstrumentation(), LifecycleInstrumentation(), CrashInstrumentation(), AnrInstrumentation(), AppStartInstrumentation(), SessionInstrumentation()]
    c.instrumentations.removeAll { listed?.contains($0.name) == false }
    c.export = .init(headers: ["x-api-key": "test"],
                     timeout: testOption("timeout").flatMap { Double($0.dropLast()) },
                     traces: .init(url: testOption("export-url") ?? "http://localhost:4318/v1/traces"),
                     logs: testOption("logs") == "off" ? nil : .init(url: "http://localhost:4318/v1/logs"),
                     metrics: testOption("metrics") == "off"
                       ? nil : .init(url: "http://localhost:4318/v1/metrics", headers: ["x-dataset": "test"],
                                      compression: testOption("metrics-compression"),
                                      temporalityPreference: testOption("temporality") == "delta" ? .delta : .cumulative))
  }
  _ = RNOtel.tracer("opentelemetry.example")
  if testOption("observable-counter") == "on" {
    _ = RNOtel.meter("shop.native").counterBuilder(name: "native.total").ofDoubles().buildWithCallback { $0.record(value: 10) }
  }
}

private func useNativeSettings(_ c: RNOtelConfig) {
  c.sampler = TestSampler { name, _ in name != "noise" }
  c.spanProcessors = [MarkSpans()]
  c.logRecordProcessors = { sdkProcessor in
    [MarkLogs(next: FilteringLogRecordProcessor(sdkProcessor) { $0.body != .string("noise") && !"\($0.attributes["exception.message"]?.description ?? "")".contains("noise") })]
  }
  c.views = [
    (InstrumentSelector.builder().setInstrument(type: .histogram).build(),
     View.builder().withAggregation(aggregation: Aggregations.explicitBucketHistogram(buckets: [5, 10])).build()),
    (InstrumentSelector.builder().setInstrument(name: "^kept.duration$").build(), View.builder().withName(name: "shop.duration").build()),
    (InstrumentSelector.builder().setInstrument(name: "^untouched$").build(), View.builder().build()),
    (InstrumentSelector.builder().setInstrument(name: "^taps$").build(), View.builder().addAttributeFilter { $0 == "screen" }.build()),
    (InstrumentSelector.builder().setInstrument(name: "^noise$").build(), View.builder().withAggregation(aggregation: Aggregations.drop()).build()),
  ]
  c.propagators = DefaultContextPropagators(textPropagators: [], baggagePropagator: W3CBaggagePropagator())
}

private func useNativeLimits(_ c: RNOtelConfig) {
  c.spanLimits = SpanLimits().settingAttributeValueLengthLimit(40).settingEventCountLimit(1)
  c.logRecordLimits = LogLimits(maxAttributeLength: 40)
}

private final class TestSampler: Sampler {
  let description = "TestSampler"
  private let isKept: (_ name: String, _ attributes: [String: AttributeValue]) -> Bool
  init(isKept: @escaping (_ name: String, _ attributes: [String: AttributeValue]) -> Bool) { self.isKept = isKept }

  func shouldSample(parentContext: SpanContext?, traceId: TraceId, name: String, kind: SpanKind, attributes: [String: AttributeValue],
                    parentLinks: [SpanData.Link]) -> any Decision {
    (isKept(name, attributes) ? Samplers.alwaysOn : Samplers.alwaysOff)
      .shouldSample(parentContext: parentContext, traceId: traceId, name: name, kind: kind, attributes: attributes, parentLinks: parentLinks)
  }
}

private struct MarkSpans: SpanProcessor {
  let isStartRequired = true
  let isEndRequired = false
  func onStart(parentContext: SpanContext?, span: any ReadableSpan) { span.setAttribute(key: "processed", value: true) }
  func onEnd(span: any ReadableSpan) {}
  func shutdown(explicitTimeout: TimeInterval?) {}
  func forceFlush(timeout: TimeInterval?) {}
}

private struct MarkLogs: LogRecordProcessor {
  let next: any LogRecordProcessor

  func onEmit(logRecord: ReadableLogRecord) {
    if "\(logRecord.attributes["exception.message"]?.description ?? "")".contains("poison") { fatalError("poison") }
    var record = logRecord
    record.setAttribute(key: "processed", value: "yes")
    next.onEmit(logRecord: record)
  }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { next.forceFlush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) -> ExportResult { next.shutdown(explicitTimeout: explicitTimeout) }
}

private func testOption(_ name: String) -> String? {
  #if OTEL_TEST_MODE
    let prefix = "--otel-\(name)="
    return ProcessInfo.processInfo.arguments.first { $0.hasPrefix(prefix) }.map { String($0.dropFirst(prefix.count)) }
  #else
    return nil
  #endif
}
