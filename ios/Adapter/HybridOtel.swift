import Foundation
import NitroModules
import ReactNativeOpenTelemetryCore

private func signalExport(_ s: SeamSignal) -> SignalExport {
  SignalExport(url: s.url, headers: Dictionary(s.headers.compactMap { h in h.value.asType(String.self).map { (h.key, $0) } },
                                               uniquingKeysWith: { _, last in last }),
               timeout: s.timeoutMillis.map { $0 / 1000 }, compression: s.compression)
}

class HybridOtel: HybridOtelSpec {
  func initialize(config: SeamConfig?) throws -> SeamInitResult {
    CrashInstrumentation.jsReportedFatalError = false
    let r = RNOtel.initialize(config.map {
      CoreConfig(serviceName: $0.serviceName, serviceVersion: $0.serviceVersion,
                 resourceAttributes: attributes(of: $0.resourceAttributes), traces: $0.traces.map(signalExport), logs: $0.logs.map(signalExport),
                 metrics: $0.metrics.map(signalExport), deltaMetrics: $0.deltaMetrics ?? false,
                 backgroundInactivityTimeout: $0.backgroundInactivityTimeout.map { $0 / 1000 },
                 maxLifetime: $0.maxLifetime.map { $0 / 1000 },
                 sampleRatio: $0.sampleRatio ?? 1, traceRatio: $0.traceRatio ?? 1,
                 ignoreUrls: $0.ignoreUrls ?? [], propagateTraceHeaderCorsUrls: $0.propagateTraceHeaderCorsUrls ?? everyUrl,
                 diskBuffering: $0.diskBuffering ?? true)
    }, instrumentations: ([LifecycleInstrumentation(), CrashInstrumentation(), AnrInstrumentation(), NetworkInstrumentation(), SessionInstrumentation()] as [any RNOtelInstrumentation])
      .filter { (config?.instrumentations ?? []).contains($0.name) })
    return SeamInitResult(alreadyInitialized: r.alreadyInitialized, testMode: r.testMode, traceRatio: r.traceRatio,
                          ignoreUrls: r.ignoreUrls, propagateTraceHeaderCorsUrls: r.propagateTraceHeaderCorsUrls,
                          logs: r.logs, metrics: r.metrics, deltaMetrics: r.deltaMetrics, error: r.error)
  }

  func handOff(spans: [SeamSpan]) throws {
    guard let core = OtelCore.instance else { return }
    core.handOff(spans.map { JsReadableSpan($0, resource: core.resource) })
  }

  func handOffLogs(logs: [SeamLog]) throws {
    guard let core = OtelCore.instance else { return }
    core.handOffLogs(logs.map { readableLogRecord($0, resource: core.resource) })
  }

  func handOffMetrics(metrics: [SeamScopeMetrics]) throws {
    guard let core = OtelCore.instance else { return }
    core.handOffMetrics(metricData(of: metrics, resource: core.resource))
  }

  func flushSync(timeoutMs: Double) throws {
    CrashInstrumentation.jsReportedFatalError = true
    OtelCore.instance?.flush(timeoutMs: timeoutMs)
  }

  func setGlobalAttributes(set: [SeamAttribute], remove: [String]) throws -> [SeamAttribute] {
    GlobalAttributes.shared.update(set: attributes(of: set), remove: remove)
      .compactMap { key, value in seamValue(value).map { SeamAttribute(key: key, value: $0) } }
  }

  func getAppStart() throws -> SeamAppStart? {
    guard let core = OtelCore.instance, !AppStartInstrumentation.startedInBackground, !core.sessions.leftForeground else { return nil }
    return SeamAppStart(startTime: AppStartInstrumentation.startTime.timeIntervalSince1970 * 1000,
                        spanContext: AppStartInstrumentation.spanContext.map {
                          SeamSpanContext(traceId: $0.traceId.hexString, spanId: $0.spanId.hexString,
                                          traceFlags: Double($0.traceFlags.byte), traceState: nil)
                        })
  }

  private static var appReady = false

  func claimAppReady() throws -> Bool {
    defer { Self.appReady = true }
    return !Self.appReady
  }

  func shutdown() throws -> Promise<Void> { Promise.parallel { OtelCore.shutdown() } }

  func getSession() throws -> SeamSession? {
    guard let sessions = OtelCore.instance?.sessions else { return nil }
    let s = sessions.current()
    return SeamSession(id: s.id, previousId: s.previousId, startTime: s.startTime.timeIntervalSince1970 * 1000,
                       maxLifetime: sessions.maxLifetime * 1000, sampled: s.sampled)
  }

  func flush(timeoutMs: Double) throws -> Promise<Void> {
    Promise.parallel { OtelCore.instance?.flush(timeoutMs: timeoutMs) }
  }
}
