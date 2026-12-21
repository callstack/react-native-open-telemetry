import OpenTelemetryApi

public final class RNOtelConfig {
  public var serviceName = ""
  public var serviceVersion: String?
  public var resourceAttributes: [String: String] = [:]
  public var export = Export(url: "")
  public var session = Session()

  public struct Export {
    public var url: String
    public var headers: [String: String]
    public init(url: String, headers: [String: String] = [:]) { self.url = url; self.headers = headers }
  }

  public struct Session {
    public var backgroundInactivityTimeout: TimeInterval
    public var maxLifetime: TimeInterval
    public init(backgroundInactivityTimeout: TimeInterval = 15 * 60, maxLifetime: TimeInterval = 4 * 60 * 60) {
      self.backgroundInactivityTimeout = backgroundInactivityTimeout; self.maxLifetime = maxLifetime
    }
  }

  init() {}

  func toCore() -> CoreConfig {
    CoreConfig(serviceName: serviceName, serviceVersion: serviceVersion,
               resourceAttributes: resourceAttributes.mapValues { .string($0) },
               exportUrl: export.url, exportHeaders: export.headers,
               backgroundInactivityTimeout: session.backgroundInactivityTimeout, maxLifetime: session.maxLifetime)
  }
}
