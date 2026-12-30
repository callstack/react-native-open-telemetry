import Foundation
import OpenTelemetrySdk

public struct FilteringLogRecordProcessor: LogRecordProcessor {
  private let delegate: any LogRecordProcessor
  private let predicate: (ReadableLogRecord) -> Bool

  public init(_ delegate: any LogRecordProcessor, _ predicate: @escaping (ReadableLogRecord) -> Bool) {
    self.delegate = delegate
    self.predicate = predicate
  }

  public func onEmit(logRecord: ReadableLogRecord) {
    if predicate(logRecord) { delegate.onEmit(logRecord: logRecord) }
  }

  public func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { delegate.forceFlush(explicitTimeout: explicitTimeout) }
  public func shutdown(explicitTimeout: TimeInterval?) -> ExportResult { delegate.shutdown(explicitTimeout: explicitTimeout) }
}
