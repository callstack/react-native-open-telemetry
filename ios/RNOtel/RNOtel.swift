import Foundation
import OpenTelemetryApi

public enum RNOtel {
  #if OTEL_TEST_MODE
    static let testMode = true
  #else
    static let testMode = false
  #endif

  public static func start(_ configure: (RNOtelConfig) -> Void) {
    let c = RNOtelConfig()
    configure(c)
    let r = initialize(c.toCore(), instrumentations: c.instrumentations)
    if let err = r.error, !r.alreadyInitialized { NSLog("RNOtel init failed; telemetry is off: %@", err) }
  }

  package static func initialize(_ config: CoreConfig?, instrumentations: [any RNOtelInstrumentation]) -> InitResult {
    let r = OtelCore.initialize(config, instrumentations: instrumentations, testMode: testMode, distroVersion: packageVersion)
    if !r.alreadyInitialized, let core = OtelCore.instance {
      if OpenTelemetry.instance.tracerProvider is DefaultTracerProvider { OpenTelemetry.registerTracerProvider(tracerProvider: core.tracerProvider) }
      if !instrumentations.contains(where: { $0 is CrashInstrumentation || $0 is AnrInstrumentation }) { deleteBufferFolders(["instrumentation/crashes"]) }
      AppLifecycle().observe()
      instrumentations.forEach { $0.install() }
    }
    return r
  }

  public static func tracer(_ name: String, version: String? = nil) -> any Tracer {
    guard let p = OtelCore.instance?.tracerProvider else { return DefaultTracer.instance }
    return p.get(instrumentationName: name, instrumentationVersion: version)
  }

  public static func meter(_ name: String, version: String? = nil) -> any Meter {
    guard let p = OtelCore.instance?.meterProvider else { return DefaultMeterProvider.instance.get(name: name) }
    let builder = p.meterBuilder(name: name)
    if let version { _ = builder.setInstrumentationVersion(instrumentationVersion: version) }
    return builder.build()
  }

  public static func logger(_ name: String, version: String? = nil) -> any Logger {
    guard let provider = OtelCore.instance?.loggerProvider else {
      return DefaultLoggerProvider.instance.get(instrumentationScopeName: name)
    }
    let builder = provider.loggerBuilder(instrumentationScopeName: name)
    if let version { _ = builder.setInstrumentationVersion(version) }
    return builder.build()
  }

  public static func setGlobalAttributes(_ attributes: [String: AttributeValue]) {
    GlobalAttributes.shared.update(set: attributes, remove: [])
  }

  public static func removeGlobalAttributes(_ keys: String...) {
    GlobalAttributes.shared.update(set: [:], remove: keys)
  }

  public static func contextFrom(traceparent: String) -> SpanContext? { ReactNativeOpenTelemetryCore.contextFrom(traceparent: traceparent) }

  public static func traceparentOf(_ span: any Span) -> String { traceparent(of: span.context) }
}
