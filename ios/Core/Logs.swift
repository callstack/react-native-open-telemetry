import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk

final class StampLogs: LogRecordProcessor {
  private let sessions: SessionTracker
  private let next: LogRecordProcessor

  init(sessions: SessionTracker, next: LogRecordProcessor) {
    self.sessions = sessions
    self.next = next
  }

  func onEmit(logRecord: ReadableLogRecord) {
    var record = logRecord
    for (key, value) in GlobalAttributes.shared.attributes.merging(sessions.current().attributes) { $1 } {
      record.setAttribute(key: key, value: value)
    }
    next.onEmit(logRecord: record)
  }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult {
    next.forceFlush(explicitTimeout: explicitTimeout)
  }

  func shutdown(explicitTimeout: TimeInterval?) -> ExportResult {
    next.shutdown(explicitTimeout: explicitTimeout)
  }
}