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

func traceNetwork(_ tracer: any Tracer, config: CoreConfig) -> URLSessionInstrumentation {
  let exportUrls = [config.traces?.url, config.logs?.url].compactMap { $0 }
  let isIgnored = matcher(config.ignoreUrls + exportUrls)
  return URLSessionInstrumentation(configuration: .init(
    shouldInstrument: { !isOwnedByReactNative($0) && !isIgnored($0) },
    shouldInjectTracingHeaders: matcher(config.propagateTraceHeaderCorsUrls),
    receivedError: { error, _, status, span in
      let error = error as NSError
      span.setAttribute(key: SemanticConventions.Error.type.rawValue, value: "\(error.domain) \(error.code)")
      guard status == 0 else { return }
      span.setAttribute(key: SemanticConventions.Http.responseStatusCode.rawValue, value: nil)
      span.status = .error(description: "")
    },
    delegateClassesToInstrument: [],
    tracer: tracer,
    semanticConvention: .stable,
    instrumentsSessionDelegatesOnResume: false))
}
