@_implementationOnly import AppLaunchEnvironment
import Foundation
@_implementationOnly import MincoreLaunchInstrumentation
import OpenTelemetryApi
import OpenTelemetrySdk
import UIKit

private let lifecycleScope = "io.opentelemetry.lifecycle"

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

public final class AppStartInstrumentation: RNOtelInstrumentation {
  public let name = "app-start"
  private nonisolated(unsafe) static var reservedContext: SpanContext?
  package static var spanContext: SpanContext? { OpenTelemetry.instance.tracerProvider is GlobalTracerProvider ? reservedContext : nil }

  public init() {}

  public func install() {
    guard let core = OtelCore.instance else { return }
    let ids = ReservedIds(core.testMode ? SequentialIds(prefix: "0d") : RandomIdGenerator())
    let tracerProvider = core.tracerProviderBuilder.with(idGenerator: ids).build()
    guard OpenTelemetry.instance.tracerProvider as AnyObject === core.tracerProvider else { return }
    OpenTelemetry.registerTracerProvider(tracerProvider: GlobalTracerProvider(lifecycle: tracerProvider, app: core.tracerProvider))
    let launchMissed = UIApplication.shared.applicationState == .active
    MincoreLaunchInstrumentation.install()
    if launchMissed { return }
    let decision = core.sampler.shouldSample(parentContext: nil, traceId: ids.traceId, name: "app.start", kind: .internal, attributes: [:], parentLinks: [])
    Self.reservedContext = SpanContext.create(traceId: ids.traceId, spanId: ids.spanId, traceFlags: TraceFlags().settingIsSampled(decision.isSampled),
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
