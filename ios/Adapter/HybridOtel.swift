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
      var core = CoreConfig()
      core.serviceName = $0.serviceName
      core.serviceVersion = $0.serviceVersion
      core.resourceAttributes = attributes(of: $0.resourceAttributes)
      core.traces = $0.traces.map(signalExport)
      core.logs = $0.logs.map(signalExport)
      core.metrics = $0.metrics.map(signalExport)
      core.deltaMetrics = $0.deltaMetrics ?? core.deltaMetrics
      core.backgroundInactivityTimeout = $0.backgroundInactivityTimeout.map { $0 / 1000 }
      core.maxLifetime = $0.maxLifetime.map { $0 / 1000 }
      core.sampleRatio = $0.sampleRatio ?? core.sampleRatio
      core.traceRatio = $0.traceRatio ?? core.traceRatio
      core.ignoreUrls = $0.ignoreUrls ?? core.ignoreUrls
      core.propagateTraceHeaderCorsUrls = $0.propagateTraceHeaderCorsUrls ?? core.propagateTraceHeaderCorsUrls
      core.diskBuffering = $0.diskBuffering ?? core.diskBuffering
      return core
    }, instrumentations: ([LifecycleInstrumentation(), CrashInstrumentation(), AnrInstrumentation(), NetworkInstrumentation(), SessionInstrumentation()] as [any RNOtelInstrumentation])
      .filter { (config?.instrumentations ?? []).contains($0.name) })
    let active = OtelCore.instance?.config ?? CoreConfig()
    return SeamInitResult(alreadyInitialized: r.alreadyInitialized, testMode: r.testMode, traceRatio: active.traceRatio,
                          ignoreUrls: active.ignoreUrls, propagateTraceHeaderCorsUrls: active.propagateTraceHeaderCorsUrls,
                          logs: active.logs != nil, metrics: active.metrics != nil, deltaMetrics: active.deltaMetrics, error: r.error)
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
