@_implementationOnly import AppLaunchEnvironment
import Foundation
@_implementationOnly import MincoreLaunchInstrumentation
import OpenTelemetryApi
import OpenTelemetrySdk
import UIKit

private let lifecycleScope = "io.opentelemetry.lifecycle"
private let launchSpan = "app.start"

private final class ReservedIds: IdGenerator, @unchecked Sendable {
  let traceId: TraceId
  let spanId: SpanId
  private let ids: any IdGenerator
  private let lock = NSLock()
  private var nextTraceId: TraceId?
  private var nextSpanId: SpanId?

  init(_ ids: any IdGenerator) {
    self.ids = ids
    traceId = ids.generateTraceId()
    spanId = ids.generateSpanId()
    nextTraceId = traceId
    nextSpanId = spanId
  }

  func generateTraceId() -> TraceId { take(&nextTraceId) ?? ids.generateTraceId() }
  func generateSpanId() -> SpanId { take(&nextSpanId) ?? ids.generateSpanId() }

  private func take<Id>(_ next: inout Id?) -> Id? {
    lock.withLock {
      defer { next = nil }
      return next
    }
  }
}

private struct GlobalTracerProvider: TracerProvider {
  let lifecycle: any TracerProvider
  let app: any TracerProvider

  func get(instrumentationName: String, instrumentationVersion: String?, schemaUrl: String?,
           attributes: [String: AttributeValue]?) -> any Tracer {
    (instrumentationName == lifecycleScope ? lifecycle : app)
      .get(instrumentationName: instrumentationName, instrumentationVersion: instrumentationVersion, schemaUrl: schemaUrl, attributes: attributes)
  }
}

private final class LaunchSampler: Sampler {
  let next: any Sampler
  nonisolated(unsafe) var dropsLaunch = false
  init(_ next: any Sampler) { self.next = next }

  func shouldSample(parentContext: SpanContext?, traceId: TraceId, name: String, kind: SpanKind,
                    attributes: [String: AttributeValue], parentLinks: [SpanData.Link]) -> any Decision {
    (dropsLaunch && name == launchSpan ? Samplers.alwaysOff : next)
      .shouldSample(parentContext: parentContext, traceId: traceId, name: name, kind: kind, attributes: attributes, parentLinks: parentLinks)
  }

  var description: String { next.description }
}

package final class AppStart {
  private let ids: ReservedIds
  private let tracerProvider: TracerProviderSdk
  private let sampler: LaunchSampler
  private var reservedContext: SpanContext?
  package var spanContext: SpanContext? { OpenTelemetry.instance.tracerProvider is GlobalTracerProvider ? reservedContext : nil }

  init(provider: TracerProviderBuilder, ids: any IdGenerator, sampler: any Sampler) {
    self.ids = ReservedIds(ids)
    self.sampler = LaunchSampler(sampler)
    tracerProvider = provider.with(sampler: self.sampler).with(idGenerator: self.ids).build()
  }

  package func install(appTracerProvider: any TracerProvider, enabled: Bool) {
    sampler.dropsLaunch = !enabled
    guard OpenTelemetry.instance.tracerProvider is DefaultTracerProvider else { return }
    OpenTelemetry.registerTracerProvider(tracerProvider: GlobalTracerProvider(lifecycle: tracerProvider, app: appTracerProvider))
    let launchMissed = UIApplication.shared.applicationState == .active
    MincoreLaunchInstrumentation.install()
    if launchMissed { return }
    let decision = sampler.shouldSample(parentContext: nil, traceId: ids.traceId, name: launchSpan, kind: .internal, attributes: [:], parentLinks: [])
    reservedContext = SpanContext.create(traceId: ids.traceId, spanId: ids.spanId, traceFlags: TraceFlags().settingIsSampled(decision.isSampled),
                                         traceState: TraceState())
  }

  package static var startedInBackground: Bool { otel_app_launch_is_background_launch() }

  package static let startTime: Date = {
    if otel_app_launch_is_active_prewarm() { return Date(timeIntervalSince1970: otel_app_launch_initializer_time()) }
    var process = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    var name = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
    guard sysctl(&name, u_int(name.count), &process, &size, nil, 0) == 0 else { return Date() }
    let start = process.kp_proc.p_starttime
    return Date(timeIntervalSince1970: TimeInterval(start.tv_sec) + TimeInterval(start.tv_usec) / TimeInterval(USEC_PER_SEC))
  }()
}
