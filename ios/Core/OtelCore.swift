import Foundation
import OpenTelemetryApi
import OpenTelemetryProtocolExporterHttp
import OpenTelemetrySdk
import ResourceExtension

final class SequentialIds: IdGenerator, @unchecked Sendable {
  private let prefix: String
  private let lock = NSLock()
  private var t = 0
  private var s = 0
  init(prefix: String) { self.prefix = prefix }
  private func pad(_ n: Int, _ w: Int) -> String { prefix + String(repeating: "0", count: w - String(n).count) + String(n) }
  func generateTraceId() -> TraceId { lock.withLock { t += 1; return TraceId(fromHexString: pad(t, 30)) } }
  func generateSpanId() -> SpanId { lock.withLock { s += 1; return SpanId(fromHexString: pad(s, 14)) } }
}

let distroName = "react-native-open-telemetry"

private let detectedAttributes: [String: AttributeValue] = {
  let app = ApplicationDataSource()
  let os = OperatingSystemDataSource()
  var attributes: [String: AttributeValue] = [
    "os.type": .string(os.type), "os.name": .string("iOS"), "os.version": .string(os.version), "device.manufacturer": .string("Apple"),
  ]
  attributes["service.name"] = app.identifier.map { .string($0) }
  attributes["service.version"] = app.version.map { .string($0) }
  attributes["device.model.identifier"] = DeviceDataSource().model.map { .string($0) }
  return attributes
}()

private let deltaExceptObservableCounters = AggregationTemporalitySelector {
  $0 == .observableCounter ? .cumulative : AggregationTemporality.deltaPreferred().getAggregationTemporality(for: $0)
}

private final class LazyExporter: SpanExporter, @unchecked Sendable {
  private let lock = NSLock()
  private var built: OtlpHttpTraceExporter?
  private var build: () -> OtlpHttpTraceExporter?
  init(_ build: @escaping () -> OtlpHttpTraceExporter?) { self.build = build }
  private var d: OtlpHttpTraceExporter? { lock.withLock { if built == nil { built = build() }; return built } }
  func export(spans: [SpanData], explicitTimeout: TimeInterval?) -> SpanExporterResultCode { d?.export(spans: spans, explicitTimeout: explicitTimeout) ?? .failure }
  func flush(explicitTimeout: TimeInterval?) -> SpanExporterResultCode { d?.flush(explicitTimeout: explicitTimeout) ?? .failure }
  func shutdown(explicitTimeout: TimeInterval?) { lock.withLock { built = nil; build = { nil } } }
  func export(spans: [SpanData], explicitTimeout: TimeInterval?) async -> SpanExporterResultCode {
    guard let d else { return .failure }
    return await d.export(spans: spans, explicitTimeout: explicitTimeout)
  }
  func flush(explicitTimeout: TimeInterval?) async -> SpanExporterResultCode {
    guard let d else { return .failure }
    return await d.flush(explicitTimeout: explicitTimeout)
  }
  func shutdown(explicitTimeout: TimeInterval?) async { lock.withLock { built = nil; build = { nil } } }
}

package final class OtelCore {
  package let resource: Resource
  let tracerProvider: TracerProviderSdk
  let config: CoreConfig
  let instrumentations: [any RNOtelInstrumentation]
  let sampler: any Sampler
  let tracerProviderBuilder: TracerProviderBuilder
  let testMode: Bool
  package let sessions: SessionTracker
  private var spans: (processor: BatchSpanProcessor, exporter: SpanExporter)?
  private(set) var logs: (batch: LogRecordProcessor, processors: LogRecordProcessor, exporter: LogRecordExporter, provider: LoggerProviderSdk)?
  var loggerProvider: LoggerProviderSdk? { logs?.provider }
  private var upstreamLogReceivers: [LogRecordProcessor] = []
  private var metrics: (provider: MeterProviderSdk, exporter: MetricExporter)?
  private let jsMetrics = DispatchQueue(label: "RNOtel JS metrics", qos: .utility)
  var meterProvider: MeterProviderSdk? { metrics?.provider }

  init(config: CoreConfig, instrumentations: [any RNOtelInstrumentation], testMode: Bool = false, distroVersion: String = "unknown") {
    self.config = config
    self.instrumentations = instrumentations
    self.testMode = testMode
    var attrs = detectedAttributes.merging(config.resourceAttributes) { $1 }
    if !config.serviceName.isEmpty { attrs["service.name"] = .string(config.serviceName) }
    if let v = config.serviceVersion, !v.isEmpty { attrs["service.version"] = .string(v) }
    attrs["telemetry.distro.name"] = .string(distroName)
    attrs["telemetry.distro.version"] = .string(distroVersion)
    resource = Resource().merging(other: Resource(attributes: attrs))

    let scheduleDelay: TimeInterval = testMode ? 120 : 5
    if let traces = config.traces {
      let folder = config.diskBuffering ? try? createBufferFolder("spans") : nil
      let http = LazyExporter {
        URL(string: traces.url).map {
          OtlpHttpTraceExporter(endpoint: $0, config: traces.configuration, httpClient: OtlpClient(signal: "traces"), envVarHeaders: traces.headers.map { ($0.key, $0.value) },
                                requeueOnFailure: folder == nil)
        }
      }
      let exporter: SpanExporter = folder.map { BufferedSpanExporter(folder: $0, http: http) } ?? http
      spans = (BatchSpanProcessor(spanExporter: exporter, scheduleDelay: scheduleDelay, exportTimeout: traces.timeout), exporter)
    }
    sessions = SessionTracker(backgroundInactivityTimeout: testMode ? 2 : config.backgroundInactivityTimeout ?? 15 * 60,
                              maxLifetime: testMode ? 30 : config.maxLifetime ?? 4 * 60 * 60,
                              sampleRatio: config.sampleRatio, testMode: testMode)
    if let export = config.logs, let url = URL(string: export.url) {
      let folder = config.diskBuffering ? try? createBufferFolder("logs") : nil
      let http = OtlpHttpLogExporter(endpoint: url, config: export.configuration, httpClient: OtlpClient(signal: "logs"), envVarHeaders: export.headers.map { ($0.key, $0.value) },
                                     requeueOnFailure: folder == nil)
      let exporter: LogRecordExporter = folder.map { BufferedLogExporter(folder: $0, http: http) } ?? http
      let batch = BatchLogRecordProcessor(logRecordExporter: exporter, scheduleDelay: scheduleDelay, exportTimeout: export.timeout)
      let processors = MultiLogRecordProcessor(logRecordProcessors: config.logRecordProcessors(batch))
      logs = (batch, processors, exporter, LoggerProviderBuilder().with(resource: resource).with(logLimits: config.logRecordLimits)
        .with(processors: [StampLogs(sessions: sessions, next: processors)])
        .build())
    }
    if let export = config.metrics, let url = URL(string: export.url) {
      let folder = config.diskBuffering ? try? createBufferFolder("metrics") : nil
      let http = OtlpHttpMetricExporter(endpoint: url, config: export.configuration,
                                        aggregationTemporalitySelector: config.deltaMetrics
                                          ? deltaExceptObservableCounters : AggregationTemporality.alwaysCumulative(),
                                        httpClient: OtlpClient(signal: "metrics"), envVarHeaders: export.headers.map { ($0.key, $0.value) },
                                        requeueOnFailure: false)
      let exporter: MetricExporter = folder.map { BufferedMetricExporter(folder: $0, http: http) } ?? http
      let reader = PeriodicMetricReaderBuilder(exporter: exporter).setInterval(timeInterval: testMode ? 120 : 60).build()
      let builder = MeterProviderSdk.builder().registerMetricReader(reader: reader)
      let keepEverything = (InstrumentSelector.builder().build(), View.builder().build())
      for (selector, view) in config.views.isEmpty ? [keepEverything] : config.views { _ = builder.registerView(selector: selector, view: view) }
      metrics = (builder.setResource(resource: resource).setExemplarFilter(exemplarFilter: AlwaysOffFilter()).build(), exporter)
    }
    sampler = Samplers.parentBased(root: SessionSampler(sessions: sessions, traces: Samplers.traceIdRatio(ratio: config.traceRatio), sampler: config.sampler),
                                   remoteParentSampled: config.sampler, localParentSampled: config.sampler)
    if let propagators = config.propagators {
      OpenTelemetry.registerPropagators(textPropagators: [propagators.textMapPropagator], baggagePropagator: propagators.textMapBaggagePropagator)
    }
    var b = TracerProviderBuilder().with(resource: resource).with(sampler: sampler).with(spanLimits: config.spanLimits)
      .add(spanProcessor: GlobalAttributes.shared).add(spanProcessor: sessions).add(spanProcessors: config.spanProcessors)
    if let spans { b = b.add(spanProcessor: spans.processor) }
    tracerProvider = (testMode ? b.with(idGenerator: SequentialIds(prefix: "0b")) : b).build()
    tracerProviderBuilder = b
  }

  func receiveUpstreamLogs(_ receiver: LogRecordProcessor) {
    upstreamLogReceivers.append(receiver)
    OpenTelemetry.registerLoggerProvider(loggerProvider: LoggerProviderBuilder().with(resource: resource)
      .with(logLimits: config.logRecordLimits).with(processors: upstreamLogReceivers).build())
  }

  package func handOff(_ ended: [ReadableSpan]) {
    for s in ended { spans?.processor.onEnd(span: s) }
  }

  package func handOffLogs(_ records: [ReadableLogRecord]) {
    for r in records { logs?.batch.onEmit(logRecord: r) }
  }

  package func handOffMetrics(_ handedOff: [MetricData]) {
    guard let exporter = metrics?.exporter else { return }
    jsMetrics.async { _ = exporter.export(metrics: handedOff) }
  }

  package func flush(timeoutMs: Double) {
    let deadline = Date().addingTimeInterval(timeoutMs / 1000)
    func remaining() -> TimeInterval { max(deadline.timeIntervalSinceNow, 0.001) }
    let queue = DispatchQueue.global(qos: .userInitiated)
    let flushed = DispatchGroup()
    queue.async(group: flushed) { [logs] in
      _ = logs?.batch.forceFlush(explicitTimeout: remaining())
      _ = logs?.processors.forceFlush(explicitTimeout: remaining())
      _ = logs?.exporter.forceFlush(explicitTimeout: remaining())
    }
    queue.async(group: flushed) { [spans, tracerProvider] in
      spans?.processor.forceFlush(timeout: remaining())
      tracerProvider.forceFlush(timeout: remaining())
      _ = spans?.exporter.flush(explicitTimeout: remaining())
    }
    queue.async(group: flushed) { [metrics, jsMetrics] in
      jsMetrics.sync {
        _ = metrics?.provider.forceFlush()
        _ = metrics?.exporter.flush()
      }
    }
    _ = flushed.wait(timeout: .now() + remaining())
  }

  private func shutdown() {
    flush(timeoutMs: 10_000)
    tracerProvider.shutdown()
    _ = logs?.processors.shutdown(explicitTimeout: nil)
    _ = logs?.batch.shutdown(explicitTimeout: nil)
    _ = metrics?.provider.shutdown()
    deleteBufferFolders()
  }

  private static let lock = NSLock()
  private static var state: InitResult?
  package private(set) static var instance: OtelCore?

  @discardableResult
  package static func initialize(_ config: CoreConfig?, instrumentations: [any RNOtelInstrumentation], testMode: Bool = false, distroVersion: String = "unknown") -> InitResult {
    lock.withLock {
      if var s = state { s.alreadyInitialized = true; return s }
      guard let config else { return InitResult(alreadyInitialized: false, testMode: testMode, error: "not initialized: no config") }
      if !config.diskBuffering { DispatchQueue.global(qos: .utility).async(execute: deleteBufferFolders) }
      let err = validateExport(config) ?? validateTraceRatio(config.traceRatio)
      if err == nil && config.diskBuffering { deleteSignalBufferFolders(config) }
      let result = InitResult(alreadyInitialized: false, testMode: testMode, error: err, traceRatio: config.traceRatio,
                              ignoreUrls: config.ignoreUrls, propagateTraceHeaderCorsUrls: config.propagateTraceHeaderCorsUrls,
                              logs: config.logs != nil, metrics: config.metrics != nil, deltaMetrics: config.deltaMetrics)
      if err == nil { instance = OtelCore(config: config, instrumentations: instrumentations, testMode: testMode, distroVersion: distroVersion) }
      state = result
      return result
    }
  }

  package static func shutdown() {
    let core = lock.withLock {
      defer {
        instance = nil
        state?.error = "telemetry was shut down"
      }
      return instance
    }
    core?.shutdown()
  }

  static func resetForTest() { lock.withLock { state = nil; instance = nil } }
}
