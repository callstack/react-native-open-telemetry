import OpenTelemetryApi
import OpenTelemetrySdk

public final class RNOtelConfig {
  public var serviceName = ""
  public var serviceVersion: String?
  public var resourceAttributes: [String: String] = [:]
  public var traceRatio = 1.0
  public var sampler: any Sampler = Samplers.alwaysOn
  public var ignoreUrls: [String] = []
  public var propagateTraceHeaderCorsUrls = everyUrl
  public var propagators: (any ContextPropagators)?
  public var spanProcessors: [any SpanProcessor] = []
  public var logRecordProcessors: (_ sdkProcessor: any LogRecordProcessor) -> [any LogRecordProcessor] = { [$0] }
  public var views: [(InstrumentSelector, View)] = []
  public var spanLimits = SpanLimits()
  public var logRecordLimits = LogLimits()
  public var instrumentations: [any RNOtelInstrumentation] = []
  public var export = Export()
  public var session = Session()
  public var diskBuffering = DiskBuffering()

  public struct Export {
    public var headers: [String: String]
    public var timeout: TimeInterval?
    public var compression: String?
    public var traces: Signal?
    public var logs: Signal?
    public var metrics: Metrics?
    public init(headers: [String: String] = [:], timeout: TimeInterval? = nil, compression: String? = nil,
                traces: Signal? = nil, logs: Signal? = nil, metrics: Metrics? = nil) {
      self.headers = headers; self.timeout = timeout; self.compression = compression
      self.traces = traces; self.logs = logs; self.metrics = metrics
    }
  }

  public struct Signal {
    public var url: String
    public var headers: [String: String]
    public var timeout: TimeInterval?
    public var compression: String?
    public init(url: String, headers: [String: String] = [:], timeout: TimeInterval? = nil, compression: String? = nil) {
      self.url = url; self.headers = headers; self.timeout = timeout; self.compression = compression
    }

    func toCore(shared: Export) -> SignalExport? {
      url.isEmpty ? nil : SignalExport(url: url, headers: shared.headers.merging(headers) { _, own in own },
                                       timeout: timeout ?? shared.timeout, compression: compression ?? shared.compression)
    }
  }

  @dynamicMemberLookup
  public struct Metrics {
    var signal: Signal
    public var temporalityPreference: AggregationTemporality
    public init(url: String, headers: [String: String] = [:], timeout: TimeInterval? = nil, compression: String? = nil,
                temporalityPreference: AggregationTemporality = .cumulative) {
      signal = Signal(url: url, headers: headers, timeout: timeout, compression: compression)
      self.temporalityPreference = temporalityPreference
    }

    public subscript<Value>(dynamicMember setting: WritableKeyPath<Signal, Value>) -> Value {
      get { signal[keyPath: setting] }
      set { signal[keyPath: setting] = newValue }
    }
  }

  public struct Session {
    public var backgroundInactivityTimeout: TimeInterval?
    public var maxLifetime: TimeInterval?
    public var sampleRatio: Double
    public init(backgroundInactivityTimeout: TimeInterval? = nil, maxLifetime: TimeInterval? = nil, sampleRatio: Double = 1) {
      self.backgroundInactivityTimeout = backgroundInactivityTimeout; self.maxLifetime = maxLifetime
      self.sampleRatio = sampleRatio
    }
  }

  public struct DiskBuffering {
    public var enabled: Bool
    public init(enabled: Bool = true) { self.enabled = enabled }
  }

  init() {}

  func toCore() -> CoreConfig {
    var core = CoreConfig()
    core.serviceName = serviceName
    core.serviceVersion = serviceVersion
    core.resourceAttributes = resourceAttributes.mapValues { .string($0) }
    core.traces = export.traces?.toCore(shared: export)
    core.logs = export.logs?.toCore(shared: export)
    core.metrics = export.metrics?.signal.toCore(shared: export)
    core.deltaMetrics = export.metrics?.temporalityPreference == .delta
    core.backgroundInactivityTimeout = session.backgroundInactivityTimeout
    core.maxLifetime = session.maxLifetime
    core.sampleRatio = session.sampleRatio
    core.traceRatio = traceRatio
    core.ignoreUrls = ignoreUrls
    core.propagateTraceHeaderCorsUrls = propagateTraceHeaderCorsUrls
    core.diskBuffering = diskBuffering.enabled
    core.sampler = sampler
    core.spanProcessors = spanProcessors
    core.logRecordProcessors = logRecordProcessors
    core.views = views
    core.spanLimits = spanLimits
    core.logRecordLimits = logRecordLimits
    core.propagators = propagators
    return core
  }
}
