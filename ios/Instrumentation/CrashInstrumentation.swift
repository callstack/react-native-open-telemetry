@_implementationOnly import Crash
import Foundation
@_implementationOnly import KSCrashRecording
import OpenTelemetryApi
import OpenTelemetrySdk

public final class CrashInstrumentation: RNOtelInstrumentation {
  public let name = "crash"
  package nonisolated(unsafe) static var jsReportedFatalError = false

  public init() {}

  public func install() { _ = installCrashReporter() }
}

private nonisolated(unsafe) var isCrashReporterInstalled = false

func installCrashReporter() -> Bool {
  if isCrashReporterInstalled { return true }
  guard let core = OtelCore.instance, let processor = core.logProcessor, core.config.diskBuffering,
        let folder = try? createBufferFolder("crashes") else { return false }
  isCrashReporterInstalled = true
  let reportsCrashes = core.instrumentations.contains { $0 is CrashInstrumentation }
  let reportsFreezes = core.instrumentations.contains { $0 is AnrInstrumentation }
  let resource = core.resource
  let sessions = core.sessions
  let config = KSCrashInstrumentationConfig()
  let launchesFile = folder.appendingPathComponent("launches.json")
  let stored = (try? JSONDecoder().decode([Launch].self, from: Data(contentsOf: launchesFile))) ?? []
  let launches: [Launch] = stored.suffix(config.reportStoreConfiguration.maxReportCount) + [Launch(start: Date(), resource: resource)]
  try? JSONEncoder().encode(launches).write(to: launchesFile, options: .atomic)

  OpenTelemetry.registerLoggerProvider(loggerProvider: LoggerProviderBuilder().with(resource: resource)
    .with(processors: [CrashProcessor(next: processor, sessions: sessions, launches: launches)]).build())

  config.installPath = folder.path
  config.userInfoJSON = ["session.id": sessions.current().id]
  config.monitors = []
  if reportsCrashes { config.monitors.formUnion([.machException, .signal, .cppException, .nsException]) }
  if reportsFreezes { config.monitors.insert(.watchdog) }
  config.enableCompactBinaryImages = true
  config.maxStackTraceBytes = 100 * 1024
  config.willWriteReportCallback = { plan, _ in
    if !plan.pointee.isFatal || CrashInstrumentation.jsReportedFatalError || OtelCore.instance == nil { plan.pointee.shouldWriteReport = false }
  }
  KSCrashInstrumentation.install(config: config)
  return true
}

private struct Launch: Codable {
  let start: Date
  let resource: Resource
}

private struct CrashProcessor: LogRecordProcessor {
  let next: LogRecordProcessor
  let sessions: SessionTracker
  let launches: [Launch]

  func onEmit(logRecord: ReadableLogRecord) {
    guard logRecord.eventName == "device.crash" else { return }
    var attributes = logRecord.attributes
    for key in ["session.id", "session.previous_id"] {
      if case let .string(id)? = attributes[key] { attributes[key] = .string(sessions.reportedId(id)) }
    }
    let crashed = launches.last { $0.start <= logRecord.timestamp }
    next.onEmit(logRecord: ReadableLogRecord(
      resource: crashed?.resource ?? logRecord.resource, instrumentationScopeInfo: logRecord.instrumentationScopeInfo, timestamp: logRecord.timestamp,
      observedTimestamp: logRecord.observedTimestamp, severity: .fatal, attributes: attributes, eventName: "app.crash"))
    _ = next.forceFlush()
  }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { next.forceFlush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) -> ExportResult { next.shutdown(explicitTimeout: explicitTimeout) }
}
