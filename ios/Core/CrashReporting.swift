@_implementationOnly import Crash
import Foundation
@_implementationOnly import KSCrashRecording
import OpenTelemetryApi
import OpenTelemetrySdk

package enum CrashReporting {
  package nonisolated(unsafe) static var jsReportedFatalError = false

  nonisolated(unsafe) private static var isOn = false

  static func stop() {
    guard isOn else { return }
    isOn = false
    OpenTelemetry.registerLoggerProvider(loggerProvider: DefaultLoggerProvider.instance)
    if let store = KSCrash.shared.reportStore {
      for id in store.reportIDs {
        store.deleteReport(with: id.int64Value)
      }
      store.cleanupOrphanedRunSidecars()
    }
    deleteBuffers("crashes/launches.json")
  }

  static func start(in folder: URL, processor: LogRecordProcessor, resource: Resource, sessions: SessionTracker) {
    isOn = true
    let config = KSCrashInstrumentationConfig()
    let launchesFile = folder.appendingPathComponent("launches.json")
    let stored = (try? JSONDecoder().decode([Launch].self, from: Data(contentsOf: launchesFile))) ?? []
    let launches: [Launch] = stored.suffix(config.reportStoreConfiguration.maxReportCount) + [Launch(start: Date(), resource: resource)]
    try? JSONEncoder().encode(launches).write(to: launchesFile, options: .atomic)

    OpenTelemetry.registerLoggerProvider(loggerProvider: LoggerProviderBuilder().with(resource: resource)
      .with(processors: [CrashProcessor(next: processor, sessions: sessions, launches: launches)]).build())

    config.installPath = folder.path
    config.userInfoJSON = sessions.current().map { ["session.id": $0.id] }
    config.monitors = [.machException, .signal, .cppException, .nsException]
    config.enableCompactBinaryImages = true
    config.maxStackTraceBytes = 100 * 1024
    config.willWriteReportCallback = { plan, _ in
      if CrashReporting.jsReportedFatalError || !CrashReporting.isOn { plan.pointee.shouldWriteReport = false }
    }
    KSCrashInstrumentation.install(config: config)
  }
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
