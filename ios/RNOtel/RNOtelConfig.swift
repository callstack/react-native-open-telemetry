import OpenTelemetryApi

public final class RNOtelConfig {
  public var serviceName = ""
  public var serviceVersion: String?
  public var resourceAttributes: [String: String] = [:]
  public var traceRatio = 1.0
  public var ignoreUrls: [String] = []
  public var propagateTraceHeaderCorsUrls = everyUrl
  public var enabled = true
  public var export = Export()
  public var session = Session()
  public var diskBuffering = DiskBuffering()

  public struct Export {
    public var headers: [String: String]
    public var traces: Signal?
    public var logs: Signal?
    public var metrics: Signal?
    public init(headers: [String: String] = [:], traces: Signal? = nil, logs: Signal? = nil, metrics: Signal? = nil) {
      self.headers = headers; self.traces = traces; self.logs = logs; self.metrics = metrics
    }
  }

  public struct Signal {
    public var url: String
    public var headers: [String: String]
    public init(url: String, headers: [String: String] = [:]) { self.url = url; self.headers = headers }

    func toCore(shared: [String: String]) -> SignalExport? {
      url.isEmpty ? nil : SignalExport(url: url, headers: shared.merging(headers) { _, own in own })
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
    CoreConfig(serviceName: serviceName, serviceVersion: serviceVersion,
               resourceAttributes: resourceAttributes.mapValues { .string($0) },
               traces: export.traces?.toCore(shared: export.headers), logs: export.logs?.toCore(shared: export.headers),
               metrics: export.metrics?.toCore(shared: export.headers),
               backgroundInactivityTimeout: session.backgroundInactivityTimeout, maxLifetime: session.maxLifetime,
               sampleRatio: session.sampleRatio, traceRatio: traceRatio,
               ignoreUrls: ignoreUrls, propagateTraceHeaderCorsUrls: propagateTraceHeaderCorsUrls,
               diskBuffering: diskBuffering.enabled, enabled: enabled)
  }
}
