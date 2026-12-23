import Foundation
import OpenTelemetrySdk
import PersistenceExporter

private let megabyte: UInt64 = 1024 * 1024
private let oneFilePerBatch = PersistencePerformancePreset(
  maxFileSize: 4 * megabyte, maxDirectorySize: 10 * megabyte, maxFileAgeForWrite: 0.001, minFileAgeForRead: 0.5,
  maxFileAgeForRead: 18 * 60 * 60, maxObjectsInFile: 500, maxObjectSize: 4 * megabyte, synchronousWrite: true,
  initialExportDelay: 1, defaultExportDelay: 5, minExportDelay: 1, maxExportDelay: 20, exportDelayChangeRate: 0.1)

func createBufferFolder(_ name: String) throws -> URL {
  let url = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    .appendingPathComponent("opentelemetry/\(name)", isDirectory: true)
  try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url
}

final class BufferedSpanExporter: SpanExporter, @unchecked Sendable {
  private let http: SpanExporter
  private let disk: PersistenceSpanExporterDecorator

  init(folder: URL, http: SpanExporter) {
    self.http = http
    disk = PersistenceSpanExporterDecorator(spanExporter: http, storageURL: folder, performancePreset: oneFilePerBatch)
  }

  func export(spans: [SpanData], explicitTimeout: TimeInterval?) -> SpanExporterResultCode {
    if disk.export(spans: spans, explicitTimeout: explicitTimeout) == .success { return .success }
    let notEncodable = spans.filter { disk.export(spans: [$0], explicitTimeout: explicitTimeout) == .failure }
    return http.export(spans: notEncodable, explicitTimeout: explicitTimeout)
  }

  func flush(explicitTimeout: TimeInterval?) -> SpanExporterResultCode { disk.flush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) { disk.shutdown(explicitTimeout: explicitTimeout) }
}

final class BufferedLogExporter: LogRecordExporter, @unchecked Sendable {
  private let http: LogRecordExporter
  private let disk: PersistenceLogExporterDecorator

  init(folder: URL, http: LogRecordExporter) {
    self.http = http
    disk = PersistenceLogExporterDecorator(logRecordExporter: http, storageURL: folder, performancePreset: oneFilePerBatch)
  }

  func export(logRecords: [ReadableLogRecord], explicitTimeout: TimeInterval?) -> ExportResult {
    if disk.export(logRecords: logRecords, explicitTimeout: explicitTimeout) == .success { return .success }
    let notEncodable = logRecords.filter { disk.export(logRecords: [$0], explicitTimeout: explicitTimeout) == .failure }
    return http.export(logRecords: notEncodable, explicitTimeout: explicitTimeout)
  }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { disk.forceFlush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) { disk.shutdown(explicitTimeout: explicitTimeout) }
}
