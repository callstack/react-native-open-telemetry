import Foundation
import NitroModules
import ReactNativeOpenTelemetryCore

private func signalExport(_ s: SeamSignal) -> SignalExport {
  SignalExport(url: s.url, headers: Dictionary(s.headers.compactMap { h in h.value.asType(String.self).map { (h.key, $0) } },
                                               uniquingKeysWith: { _, last in last }))
}

class HybridOtel: HybridOtelSpec {
  func initialize(config: SeamConfig?) throws -> SeamInitResult {
    let r = RNOtel.initialize(config.map {
      CoreConfig(serviceName: $0.serviceName, serviceVersion: $0.serviceVersion,
                 resourceAttributes: attributes(of: $0.resourceAttributes), traces: $0.traces.map(signalExport), logs: $0.logs.map(signalExport),
                 backgroundInactivityTimeout: $0.backgroundInactivityTimeout.map { $0 / 1000 },
                 maxLifetime: $0.maxLifetime.map { $0 / 1000 },
                 sampleRatio: $0.sampleRatio ?? 1, traceRatio: $0.traceRatio ?? 1,
                 ignoreUrls: $0.ignoreUrls ?? [], propagateTraceHeaderCorsUrls: $0.propagateTraceHeaderCorsUrls ?? everyUrl)
    })
    return SeamInitResult(alreadyInitialized: r.alreadyInitialized, testMode: r.testMode, traceRatio: r.traceRatio,
                          ignoreUrls: r.ignoreUrls, propagateTraceHeaderCorsUrls: r.propagateTraceHeaderCorsUrls,
                          logs: r.logs, error: r.error)
  }

  func handOff(spans: [SeamSpan]) throws {
    guard let core = OtelCore.instance else { return }
    core.handOff(spans.map { JsReadableSpan($0, resource: core.resource) })
  }

  func handOffLogs(logs: [SeamLog]) throws {
    guard let core = OtelCore.instance else { return }
    core.handOffLogs(logs.map { readableLogRecord($0, resource: core.resource) })
  }

  func flushSync(timeoutMs: Double) throws {
    let flushed = DispatchSemaphore(value: 0)
    DispatchQueue.global(qos: .userInitiated).async {
      _ = OtelCore.instance?.flush(timeoutMs: timeoutMs)
      flushed.signal()
    }
    _ = flushed.wait(timeout: .now() + timeoutMs / 1000)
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
