import Foundation
import OpenTelemetrySdk

struct CrashLoopGuard: LogRecordProcessor {
  private let next: LogRecordProcessor
  private let marker: URL
  private let closedApp: Bool

  init(_ next: LogRecordProcessor, folder: URL) {
    self.next = next
    marker = folder.appendingPathComponent("handling")
    closedApp = (try? FileManager.default.removeItem(at: marker)) != nil
  }

  func onEmit(logRecord: ReadableLogRecord) {
    guard !closedApp else { return }
    FileManager.default.createFile(atPath: marker.path, contents: nil)
    next.onEmit(logRecord: logRecord)
    try? FileManager.default.removeItem(at: marker)
  }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { next.forceFlush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) -> ExportResult { next.shutdown(explicitTimeout: explicitTimeout) }
}
