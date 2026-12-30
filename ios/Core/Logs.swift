import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk

struct StampLogs: LogRecordProcessor {
  let sessions: SessionTracker
  let next: LogRecordProcessor

  func onEmit(logRecord: ReadableLogRecord) {
    guard OtelCore.instance != nil else { return }
    var record = logRecord
    let session = record.attributes["session.id"] == nil ? sessions.current().attributes : [:]
    for (key, value) in GlobalAttributes.shared.attributes.merging(session, uniquingKeysWith: { $1 })
      where record.attributes[key] == nil {
      record.setAttribute(key: key, value: value)
    }
    next.onEmit(logRecord: record)
  }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { next.forceFlush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) -> ExportResult { next.shutdown(explicitTimeout: explicitTimeout) }
}

struct LogPipeline: LogRecordProcessor {
  let batch: LogRecordProcessor
  let processors: LogRecordProcessor

  func onEmit(logRecord: ReadableLogRecord) { processors.onEmit(logRecord: logRecord) }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult {
    let result = batch.forceFlush(explicitTimeout: explicitTimeout)
    _ = processors.forceFlush(explicitTimeout: explicitTimeout)
    return result
  }

  func shutdown(explicitTimeout: TimeInterval?) -> ExportResult {
    _ = processors.shutdown(explicitTimeout: explicitTimeout)
    return batch.shutdown(explicitTimeout: explicitTimeout)
  }
}
