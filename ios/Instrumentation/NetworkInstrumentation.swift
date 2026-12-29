import Foundation
import OpenTelemetryApi
import URLSessionInstrumentation

private let labelsOfRequestsReactNativeOwns = ["trackingName", "shouldFollowRedirects"]

private func isOwnedByReactNative(_ request: URLRequest) -> Bool {
  labelsOfRequestsReactNativeOwns.contains { URLProtocol.property(forKey: $0, in: request) != nil }
}

private func matcher(_ patterns: [String]) -> (URLRequest) -> Bool {
  let wildcards = patterns.map { NSPredicate(format: "SELF LIKE %@", $0.replacingOccurrences(of: "?", with: "\\?")) }
  return { request in wildcards.contains { $0.evaluate(with: request.url?.absoluteString) } }
}

public final class NetworkInstrumentation: RNOtelInstrumentation {
  public let name = "network"
  private var urlSession: URLSessionInstrumentation?

  public init() {}

  public func install() {
    guard let config = OtelCore.instance?.config else { return }
    let isIgnored = matcher(config.ignoreUrls + config.signals.map(\.url))
    urlSession = URLSessionInstrumentation(configuration: .init(
      shouldInstrument: { OtelCore.instance != nil && !isOwnedByReactNative($0) && !isIgnored($0) },
      shouldInjectTracingHeaders: matcher(config.propagateTraceHeaderCorsUrls),
      receivedError: { error, _, status, span in
        let error = error as NSError
        span.setAttribute(key: SemanticConventions.Error.type.rawValue, value: "\(error.domain) \(error.code)")
        guard status == 0 else { return }
        span.setAttribute(key: SemanticConventions.Http.responseStatusCode.rawValue, value: nil)
        span.status = .error(description: "")
      },
      delegateClassesToInstrument: [],
      tracer: RNOtel.tracer("NSURLSession", version: "1.0.0"),
      semanticConvention: .stable,
      instrumentsSessionDelegatesOnResume: false))
  }
}
