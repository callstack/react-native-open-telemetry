import Foundation
import OpenTelemetryApi
import OpenTelemetryProtocolExporterHttp
import OpenTelemetrySdk
import ResourceExtension
import URLSessionInstrumentation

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

private let platformAttributes: [String: AttributeValue] = {
  let os = OperatingSystemDataSource()
  var attributes: [String: AttributeValue] = [
    "os.type": .string(os.type), "os.name": .string("iOS"), "os.version": .string(os.version), "device.manufacturer": .string("Apple"),
  ]
  attributes["device.model.identifier"] = DeviceDataSource().model.map { .string($0) }
  return attributes
}()

private final class LazyExporter: SpanExporter, @unchecked Sendable {
  private let lock = NSLock()
  private var built: OtlpHttpTraceExporter?
  private let build: () -> OtlpHttpTraceExporter?
  init(_ build: @escaping () -> OtlpHttpTraceExporter?) { self.build = build }
  private var d: OtlpHttpTraceExporter? { lock.withLock { if built == nil { built = build() }; return built } }
  func export(spans: [SpanData], explicitTimeout: TimeInterval?) -> SpanExporterResultCode { d?.export(spans: spans, explicitTimeout: explicitTimeout) ?? .failure }
  func flush(explicitTimeout: TimeInterval?) -> SpanExporterResultCode { d?.flush(explicitTimeout: explicitTimeout) ?? .failure }
  func shutdown(explicitTimeout: TimeInterval?) { d?.shutdown(explicitTimeout: explicitTimeout) }
  func export(spans: [SpanData], explicitTimeout: TimeInterval?) async -> SpanExporterResultCode {
    guard let d else { return .failure }
    return await d.export(spans: spans, explicitTimeout: explicitTimeout)
  }
  func flush(explicitTimeout: TimeInterval?) async -> SpanExporterResultCode {
    guard let d else { return .failure }
    return await d.flush(explicitTimeout: explicitTimeout)
  }
  func shutdown(explicitTimeout: TimeInterval?) async { await d?.shutdown(explicitTimeout: explicitTimeout) }
}

private final class Pipeline: @unchecked Sendable {
  private let client = OtlpClient()
  let spans: (processor: BatchSpanProcessor, exporter: SpanExporter)?
  let logs: (processor: BatchLogRecordProcessor, exporter: LogRecordExporter)?
  let metrics: MetricExporter?

  init(config: CoreConfig, testMode: Bool) {
    let client = client
    let scheduleDelay: TimeInterval = testMode ? 120 : 5
    spans = config.traces.map { traces in
      let folder = config.diskBuffering ? try? createBufferFolder("spans") : nil
      let http = LazyExporter {
        URL(string: traces.url).map {
          OtlpHttpTraceExporter(endpoint: $0, httpClient: client, envVarHeaders: traces.headers.map { ($0.key, $0.value) },
                                requeueOnFailure: folder == nil)
        }
      }
      let exporter: SpanExporter = folder.map { BufferedSpanExporter(folder: $0, client: client, http: http) } ?? http
      return (BatchSpanProcessor(spanExporter: exporter, scheduleDelay: scheduleDelay), exporter)
    }
    logs = config.logs.flatMap { export in
      guard let url = URL(string: export.url) else { return nil }
      let folder = config.diskBuffering ? try? createBufferFolder("logs") : nil
      let http = OtlpHttpLogExporter(endpoint: url, httpClient: client, envVarHeaders: export.headers.map { ($0.key, $0.value) },
                                     requeueOnFailure: folder == nil)
      let exporter: LogRecordExporter = folder.map { BufferedLogExporter(folder: $0, client: client, http: http) } ?? http
      return (BatchLogRecordProcessor(logRecordExporter: exporter, scheduleDelay: scheduleDelay), exporter)
    }
    metrics = config.metrics.flatMap { export in
      guard let url = URL(string: export.url) else { return nil }
      let folder = config.diskBuffering ? try? createBufferFolder("metrics") : nil
      let http = OtlpHttpMetricExporter(endpoint: url, httpClient: client, envVarHeaders: export.headers.map { ($0.key, $0.value) },
                                        requeueOnFailure: false)
      return folder.map { BufferedMetricExporter(folder: $0, client: client, http: http) } ?? http
    }
  }

  func discard() {
    client.close { ["spans", "logs", "metrics"].forEach(deleteBuffers) }
    DispatchQueue.global(qos: .utility).async {
      self.spans?.processor.shutdown()
      _ = self.logs?.processor.shutdown()
    }
  }
}

private final class CurrentPipeline: SpanProcessor, MetricExporter, @unchecked Sendable {
  private let lock = NSLock()
  private var pipeline: Pipeline?
  var value: Pipeline? { lock.withLock { pipeline } }

  func replace(with next: Pipeline?) {
    lock.withLock {
      defer { pipeline = next }
      return pipeline
    }?.discard()
  }

  let isStartRequired = false
  let isEndRequired = true
  func onStart(parentContext: SpanContext?, span: ReadableSpan) {}
  func onEnd(span: ReadableSpan) { value?.spans?.processor.onEnd(span: span) }
  func forceFlush(timeout: TimeInterval?) { value?.spans?.processor.forceFlush(timeout: timeout) }
  func shutdown(explicitTimeout: TimeInterval?) {}

  func export(metrics: [MetricData]) -> ExportResult { value?.metrics?.export(metrics: metrics) ?? .success }
  func flush() -> ExportResult { value?.metrics?.flush() ?? .success }
  func shutdown() -> ExportResult { .success }
  func getAggregationTemporality(for instrument: InstrumentType) -> AggregationTemporality { .cumulative }
}

package final class OtelCore {
  package let resource: Resource
  let tracerProvider: TracerProviderSdk
  let meterProvider: MeterProviderSdk?
  package let appStart: AppStart
  private let network: URLSessionInstrumentation
  package let sessions: SessionTracker
  private let config: CoreConfig
  private let testMode: Bool
  private let pipeline = CurrentPipeline()
  private let jsMetrics = DispatchQueue(label: "RNOtel JS metrics", qos: .utility)

  init(config: CoreConfig, testMode: Bool = false, distroVersion: String = "unknown") {
    self.config = config
    self.testMode = testMode
    var attrs = platformAttributes.merging(config.resourceAttributes) { $1 }
    attrs["service.name"] = .string(config.serviceName)
    if let v = config.serviceVersion { attrs["service.version"] = .string(v) }
    attrs["telemetry.distro.name"] = .string(distroName)
    attrs["telemetry.distro.version"] = .string(distroVersion)
    resource = Resource().merging(other: Resource(attributes: attrs))

    sessions = SessionTracker(backgroundInactivityTimeout: testMode ? 2 : config.backgroundInactivityTimeout ?? 15 * 60,
                              maxLifetime: testMode ? 30 : config.maxLifetime ?? 4 * 60 * 60,
                              sampleRatio: config.sampleRatio, testMode: testMode)
    if config.metrics == nil {
      meterProvider = nil
    } else {
      let reader = PeriodicMetricReaderBuilder(exporter: pipeline).setInterval(timeInterval: testMode ? 120 : 60).build()
      meterProvider = MeterProviderSdk.builder().registerMetricReader(reader: reader)
        .registerView(selector: InstrumentSelector.builder().build(), view: viewRecordingWhileEnabled(sessions))
        .setResource(resource: resource).setExemplarFilter(exemplarFilter: AlwaysOffFilter()).build()
    }
    let sampler = SessionSampler(sessions: sessions, traces: Samplers.traceIdRatio(ratio: config.traceRatio))
    let b = TracerProviderBuilder().with(resource: resource).with(sampler: sampler)
      .add(spanProcessor: GlobalAttributes.shared).add(spanProcessor: sessions).add(spanProcessor: pipeline)
    tracerProvider = (testMode ? b.with(idGenerator: SequentialIds(prefix: "0b")) : b).build()
    appStart = AppStart(provider: b, ids: testMode ? SequentialIds(prefix: "0d") : RandomIdGenerator(), sampler: sampler)
    network = traceNetwork(tracerProvider.get(instrumentationName: "NSURLSession", instrumentationVersion: "1.0.0"), config: config, sessions: sessions)
    setEnabled(config.enabled)
  }

  private func setEnabled(_ enabled: Bool) {
    if enabled && sessions.isEnabled { return }
    if !enabled { config.logs == nil ? deleteBuffers("crashes") : CrashReporting.stop() }
    let next = enabled ? Pipeline(config: config, testMode: testMode) : nil
    pipeline.replace(with: next)
    sessions.setEnabled(enabled)
    if config.diskBuffering, let logs = next?.logs, let folder = try? createBufferFolder("crashes") {
      CrashReporting.start(in: folder, processor: logs.processor, resource: resource, sessions: sessions)
    }
  }

  package func handOff(_ ended: [ReadableSpan]) {
    for s in ended { pipeline.onEnd(span: s) }
  }

  package func handOffLogs(_ records: [ReadableLogRecord]) {
    let processor = pipeline.value?.logs?.processor
    for r in records { processor?.onEmit(logRecord: r) }
  }

  package func handOffMetrics(_ handedOff: [MetricData]) {
    guard let exporter = pipeline.value?.metrics else { return }
    jsMetrics.async { _ = exporter.export(metrics: handedOff) }
  }

  package func flush(timeoutMs: Double) {
    guard let pipeline = pipeline.value else { return }
    let deadline = Date().addingTimeInterval(timeoutMs / 1000)
    func remaining() -> TimeInterval { max(deadline.timeIntervalSinceNow, 0.001) }
    let queue = DispatchQueue.global(qos: .userInitiated)
    let flushed = DispatchGroup()
    queue.async(group: flushed) {
      pipeline.logs?.processor.forceFlush(timeout: remaining())
      _ = pipeline.logs?.exporter.forceFlush(explicitTimeout: remaining())
    }
    queue.async(group: flushed) {
      pipeline.spans?.processor.forceFlush(timeout: remaining())
      _ = pipeline.spans?.exporter.flush(explicitTimeout: remaining())
    }
    queue.async(group: flushed) { [meterProvider, jsMetrics] in
      jsMetrics.sync {
        _ = meterProvider?.forceFlush()
        _ = pipeline.metrics?.flush()
      }
    }
    _ = flushed.wait(timeout: .now() + remaining())
  }

  private static let choiceKey = "com.callstack.otel.enabled"

  package static func setEnabled(_ enabled: Bool) {
    lock.withLock {
      UserDefaults.standard.set(enabled, forKey: choiceKey)
      instance?.setEnabled(enabled)
    }
  }

  private static let lock = NSLock()
  private static var state: InitResult?
  package private(set) static var instance: OtelCore?

  @discardableResult
  package static func initialize(_ config: CoreConfig?, testMode: Bool = false, distroVersion: String = "unknown") -> InitResult {
    lock.withLock {
      if var s = state { s.alreadyInitialized = true; return s }
      guard var config else { return InitResult(alreadyInitialized: false, testMode: testMode, error: "not initialized: no config") }
      config.enabled = UserDefaults.standard.object(forKey: choiceKey) as? Bool ?? config.enabled
      if !config.enabled { deleteBuffers() }
      else if !config.diskBuffering { DispatchQueue.global(qos: .utility).async { deleteBuffers() } }
      let err = validateExport(config) ?? validateTraceRatio(config.traceRatio)
      if err == nil && config.diskBuffering { deleteSignalBufferFolders(config) }
      let result = InitResult(alreadyInitialized: false, testMode: testMode, error: err, traceRatio: config.traceRatio,
                              ignoreUrls: config.ignoreUrls, propagateTraceHeaderCorsUrls: config.propagateTraceHeaderCorsUrls,
                              logs: config.logs != nil, metrics: config.metrics != nil)
      if err == nil { instance = OtelCore(config: config, testMode: testMode, distroVersion: distroVersion) }
      state = result
      return result
    }
  }

  static func resetForTest() { lock.withLock { state = nil; instance = nil } }
}
