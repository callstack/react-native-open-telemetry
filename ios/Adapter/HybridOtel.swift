import Foundation
import NitroModules
import ReactNativeOpenTelemetryCore

class HybridOtel: HybridOtelSpec {
  func initialize(config: SeamConfig?) throws -> SeamInitResult {
    let r = RNOtel.initialize(config.map {
      CoreConfig(serviceName: $0.serviceName, serviceVersion: $0.serviceVersion,
                 resourceAttributes: attributes(of: $0.resourceAttributes), exportUrl: $0.exportUrl,
                 exportHeaders: Dictionary($0.exportHeaders.compactMap { h in h.value.asType(String.self).map { (h.key, $0) } },
                                           uniquingKeysWith: { _, last in last }),
                 backgroundInactivityTimeout: $0.backgroundInactivityTimeout.map { $0 / 1000 },
                 maxLifetime: $0.maxLifetime.map { $0 / 1000 },
                 sampleRatio: $0.sampleRatio ?? 1, traceRatio: $0.traceRatio ?? 1,
                 ignoreUrls: $0.ignoreUrls ?? [], propagateTraceHeaderCorsUrls: $0.propagateTraceHeaderCorsUrls ?? everyUrl)
    })
    return SeamInitResult(alreadyInitialized: r.alreadyInitialized, testMode: r.testMode, traceRatio: r.traceRatio,
                          ignoreUrls: r.ignoreUrls, propagateTraceHeaderCorsUrls: r.propagateTraceHeaderCorsUrls, error: r.error)
  }

  func handOff(spans: [SeamSpan]) throws {
    guard let core = OtelCore.instance else { return }
    core.handOff(spans.map { JsReadableSpan($0, resource: core.resource) })
  }

  func setGlobalAttributes(set: [SeamAttribute], remove: [String]) throws -> [SeamAttribute] {
    GlobalAttributes.shared.update(set: attributes(of: set), remove: remove)
      .compactMap { key, value in seamValue(value).map { SeamAttribute(key: key, value: $0) } }
  }

  func getSession() throws -> SeamSession {
    guard let sessions = OtelCore.instance?.sessions else { throw RuntimeError.error(withMessage: "not initialized") }
    let s = sessions.current()
    return SeamSession(id: s.id, previousId: s.previousId, startTime: s.startTime.timeIntervalSince1970 * 1000,
                       maxLifetime: sessions.maxLifetime * 1000, sampled: s.sampled)
  }

  func flush(timeoutMs: Double) throws -> Promise<Void> {
    Promise.parallel { _ = OtelCore.instance?.flush(timeoutMs: timeoutMs) }
  }
}
