import Foundation
import OpenTelemetrySdk
import PersistenceExporter

private let megabyte: UInt64 = 1024 * 1024
private let oneFilePerBatch = PersistencePerformancePreset(
  maxFileSize: 4 * megabyte, maxDirectorySize: 10 * megabyte, maxFileAgeForWrite: 0.001, minFileAgeForRead: 0.5,
  maxFileAgeForRead: 18 * 60 * 60, maxObjectsInFile: 500, maxObjectSize: 4 * megabyte, synchronousWrite: true,
  initialExportDelay: 1, defaultExportDelay: 5, minExportDelay: 1, maxExportDelay: 20, exportDelayChangeRate: 0.1)

private func buffersFolder() throws -> URL {
  try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    .appendingPathComponent("opentelemetry", isDirectory: true)
}

func deleteBufferFolders() { try? FileManager.default.removeItem(at: buffersFolder()) }

func deleteSignalBufferFolders(_ config: CoreConfig) {
  var names: [String] = []
  if config.traces == nil { names.append("spans") }
  if config.logs == nil {
    names.append("logs")
    names.append("instrumentation")
  }
  if config.metrics == nil { names.append("metrics") }
  deleteBufferFolders(names)
}

func deleteBufferFolders(_ names: [String]) {
  guard !names.isEmpty else { return }
  DispatchQueue.global(qos: .utility).async {
    for name in names { try? FileManager.default.removeItem(at: buffersFolder().appendingPathComponent(name, isDirectory: true)) }
  }
}

func createBufferFolder(_ name: String) throws -> URL {
  let url = try buffersFolder().appendingPathComponent(name, isDirectory: true)
  try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url
}

private func jsonSize(_ items: [some Encodable]) -> Int? { try? JSONEncoder().encode(items).count }

private func leftToSend<Item: Encodable>(_ batch: [Item], in folder: URL, store: ([Item]) -> Void) -> [Item] {
  guard !batch.isEmpty else { return [] }
  guard let size = jsonSize(batch) else {
    let byEncodable = Dictionary(grouping: batch) { jsonSize([$0]) != nil }
    return byEncodable[false, default: []] + leftToSend(byEncodable[true, default: []], in: folder, store: store)
  }
  let start = Date()
  store(batch)
  let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
  let isStored = files.contains {
    let file = try? $0.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
    return (file?.contentModificationDate ?? .distantPast) >= start && (file?.fileSize ?? 0) >= size
  }
  return isStored ? [] : batch
}

final class BufferedSpanExporter: SpanExporter, @unchecked Sendable {
  private let folder: URL
  private let http: SpanExporter
  private let disk: PersistenceSpanExporterDecorator

  init(folder: URL, http: SpanExporter) {
    self.folder = folder
    self.http = http
    disk = PersistenceSpanExporterDecorator(spanExporter: http, storageURL: folder, performancePreset: oneFilePerBatch)
  }

  func export(spans: [SpanData], explicitTimeout: TimeInterval?) -> SpanExporterResultCode {
    let unstored = leftToSend(spans, in: folder) { _ = disk.export(spans: $0, explicitTimeout: explicitTimeout) }
    return unstored.isEmpty ? .success : http.export(spans: unstored, explicitTimeout: explicitTimeout)
  }

  func flush(explicitTimeout: TimeInterval?) -> SpanExporterResultCode { disk.flush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) { http.shutdown(explicitTimeout: explicitTimeout) }
}

final class BufferedLogExporter: LogRecordExporter, @unchecked Sendable {
  private let folder: URL
  private let http: LogRecordExporter
  private let disk: PersistenceLogExporterDecorator

  init(folder: URL, http: LogRecordExporter) {
    self.folder = folder
    self.http = http
    disk = PersistenceLogExporterDecorator(logRecordExporter: http, storageURL: folder, performancePreset: oneFilePerBatch)
  }

  func export(logRecords: [ReadableLogRecord], explicitTimeout: TimeInterval?) -> ExportResult {
    let unstored = leftToSend(logRecords, in: folder) { _ = disk.export(logRecords: $0, explicitTimeout: explicitTimeout) }
    return unstored.isEmpty ? .success : http.export(logRecords: unstored, explicitTimeout: explicitTimeout)
  }

  func forceFlush(explicitTimeout: TimeInterval?) -> ExportResult { disk.forceFlush(explicitTimeout: explicitTimeout) }
  func shutdown(explicitTimeout: TimeInterval?) { http.shutdown(explicitTimeout: explicitTimeout) }
}

final class BufferedMetricExporter: MetricExporter, @unchecked Sendable {
  private let folder: URL
  private let http: MetricExporter
  private let disk: PersistenceMetricExporterDecorator

  init(folder: URL, http: MetricExporter) {
    self.folder = folder
    self.http = http
    disk = PersistenceMetricExporterDecorator(metricExporter: http, storageURL: folder, performancePreset: oneFilePerBatch)
  }

  func export(metrics: [MetricData]) -> ExportResult {
    let unstored = leftToSend(metrics, in: folder) { _ = disk.export(metrics: $0) }
    return unstored.isEmpty ? .success : http.export(metrics: unstored)
  }

  func flush() -> ExportResult { disk.flush() }
  func shutdown() -> ExportResult { http.shutdown() }
  func getAggregationTemporality(for instrument: InstrumentType) -> AggregationTemporality { http.getAggregationTemporality(for: instrument) }
}
