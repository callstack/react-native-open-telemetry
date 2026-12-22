import OpenTelemetryApi

public final class RNOtelConfig {
  public var serviceName = ""
  public var serviceVersion: String?
  public var resourceAttributes: [String: String] = [:]
  public var traceRatio = 1.0
  public var ignoreUrls: [String] = []
  public var propagateTraceHeaderCorsUrls = everyUrl
  public var export = Export(url: "")
  public var session = Session()

  public struct Export {
    public var url: String
    public var headers: [String: String]
    public init(url: String, headers: [String: String] = [:]) { self.url = url; self.headers = headers }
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

  init() {}

  func toCore() -> CoreConfig {
    CoreConfig(serviceName: serviceName, serviceVersion: serviceVersion,
               resourceAttributes: resourceAttributes.mapValues { .string($0) },
               exportUrl: export.url, exportHeaders: export.headers,
               backgroundInactivityTimeout: session.backgroundInactivityTimeout, maxLifetime: session.maxLifetime,
               sampleRatio: session.sampleRatio, traceRatio: traceRatio,
               ignoreUrls: ignoreUrls, propagateTraceHeaderCorsUrls: propagateTraceHeaderCorsUrls)
  }
}
