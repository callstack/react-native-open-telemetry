import Foundation
import OpenTelemetryProtocolExporterHttp
import OpenTelemetrySdk
import PersistenceExporter

private let retryable: Set<Int> = [429, 502, 503, 504]

struct OtlpClient: HTTPClient {
  private let session = URLSession(configuration: .ephemeral)

  func send(request: URLRequest, completion: @escaping (Result<HTTPURLResponse, Error>) -> Void) {
    nonisolated(unsafe) let completion = completion
    session.dataTask(with: request) { _, response, error in
      completion(Result { try accepted(response, error) })
    }.resume()
  }

  func send(request: URLRequest) async throws -> HTTPURLResponse {
    try accepted(try await session.data(for: request).1, nil)
  }
}

private func accepted(_ response: URLResponse?, _ error: Error?) throws -> HTTPURLResponse {
  guard let http = response as? HTTPURLResponse, !retryable.contains(http.statusCode) else { throw error ?? URLError(.badServerResponse) }
  return http
}

private let megabyte: UInt64 = 1024 * 1024
private let oneFilePerBatch = PersistencePerformancePreset(
  maxFileSize: 4 * megabyte, maxDirectorySize: 10 * megabyte, maxFileAgeForWrite: 0.001, minFileAgeForRead: 0.5,
  maxFileAgeForRead: 18 * 60 * 60, maxObjectsInFile: 500, maxObjectSize: 4 * megabyte, synchronousWrite: true,
  initialExportDelay: 1, defaultExportDelay: 5, minExportDelay: 1, maxExportDelay: 20, exportDelayChangeRate: 0.1)

private func folder(_ dir: URL, _ name: String) -> URL {
  let url = dir.appendingPathComponent(name, isDirectory: true)
  try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url
}

final class BufferedSpanExporter: SpanExporter, @unchecked Sendable {
  private let http: SpanExporter
  private let disk: PersistenceSpanExporterDecorator
  init(dir: URL, http: SpanExporter) {
    self.http = http
    disk = PersistenceSpanExporterDecorator(spanExporter: http, storageURL: folder(dir, "spans"), performancePreset: oneFilePerBatch)
  }
  func export(spans: [SpanData], explicitTimeout: TimeInterval?) -> SpanExporterResultCode {
    disk.export(spans: spans, explicitTimeout: explicitTimeout) == .success ? .success : http.export(spans: spans, explicitTimeout: explicitTimeout)
  }
  func flush(explicitTimeout: TimeInterval?) -> SpanExporterResultCode { disk.flush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) { disk.shutdown(explicitTimeout: explicitTimeout) }
}

final class BufferedLogExporter: LogRecordExporter, @unchecked Sendable {
  private let http: LogRecordExporter
  private let disk: PersistenceLogExporterDecorator
  init(dir: URL, http: LogRecordExporter) {
    self.http = http
    disk = PersistenceLogExporterDecorator(logRecordExporter: http, storageURL: folder(dir, "logs"), performancePreset: oneFilePerBatch)
  }
  func export(logRecords: [ReadableLogRecord], explicitTimeout: TimeInterval?) -> ExportResult {
    disk.export(logRecords: logRecords, explicitTimeout: explicitTimeout) == .success ? .success : http.export(logRecords: logRecords, explicitTimeout: explicitTimeout)
  }
  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { disk.forceFlush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) { disk.shutdown(explicitTimeout: explicitTimeout) }
}
