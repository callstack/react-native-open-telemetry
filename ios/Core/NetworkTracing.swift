import Foundation
import OpenTelemetryApi
import URLSessionInstrumentation

private let labelsOfRequestsReactNativeOwns = ["trackingName", "shouldFollowRedirects"]

private func isOwnedByReactNative(_ request: URLRequest) -> Bool {
  labelsOfRequestsReactNativeOwns.contains { URLProtocol.property(forKey: $0, in: request) != nil }
}

private func matcher(_ patterns: [String]) -> (URLRequest) -> Bool {
  let regexes = patterns.map { pattern in
    let escaped = pattern.components(separatedBy: "*").map(NSRegularExpression.escapedPattern).joined(separator: ".*")
    return try! NSRegularExpression(pattern: "^\(escaped)$")
  }
  return { request in
    guard let url = request.url?.absoluteString else { return false }
    return regexes.contains { $0.firstMatch(in: url, range: NSRange(url.startIndex..., in: url)) != nil }
  }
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
