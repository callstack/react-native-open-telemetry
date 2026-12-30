import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk
@_implementationOnly import Sessions

public final class SessionInstrumentation: RNOtelInstrumentation {
  public let name = "session"

  public init() {}

  public func install() {
    guard let core = OtelCore.instance, let processor = core.logPipeline else { return }
    core.receiveUpstreamLogs(SessionEventProcessor(next: StampLogs(sessions: core.sessions, next: processor), sessions: core.sessions))
    SessionEventInstrumentation.install()
  }
}

private struct SessionEventProcessor: LogRecordProcessor {
  let next: LogRecordProcessor
  let sessions: SessionTracker

  func onEmit(logRecord: ReadableLogRecord) {
    guard [SessionConstants.sessionStartEvent, SessionConstants.sessionEndEvent].contains(logRecord.eventName) else { return }
    var attributes = sessions.reportedIds(logRecord.attributes)
    attributes[SessionConstants.sessionSamplingDecision] = nil
    if logRecord.eventName == SessionConstants.sessionEndEvent { attributes["session.previous_id"] = nil }
    next.onEmit(logRecord: ReadableLogRecord(
      resource: logRecord.resource, instrumentationScopeInfo: logRecord.instrumentationScopeInfo, timestamp: logRecord.timestamp,
      observedTimestamp: logRecord.observedTimestamp, severity: logRecord.severity, attributes: attributes, eventName: logRecord.eventName, logLimits: logRecord.logLimits))
  }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { next.forceFlush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) -> ExportResult { next.shutdown(explicitTimeout: explicitTimeout) }
}
