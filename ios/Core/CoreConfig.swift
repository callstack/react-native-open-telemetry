import Foundation
import OpenTelemetryApi
import OpenTelemetryProtocolExporterCommon
import OpenTelemetrySdk

package let everyUrl = ["*"]

package struct SignalExport {
  let url: String
  let headers: [String: String]
  let timeout: TimeInterval
  let compression: String
  var configuration: OtlpConfiguration { .init(timeout: timeout, compression: compression == "none" ? .none : .gzip) }
  package init(url: String, headers: [String: String], timeout: TimeInterval?, compression: String?) {
    self.url = url; self.headers = headers
    self.timeout = timeout ?? 10; self.compression = compression ?? "gzip"
  }
}

package struct CoreConfig {
  package var serviceName = ""
  package var serviceVersion: String?
  package var resourceAttributes: [String: AttributeValue] = [:]
  package var traces: SignalExport?
  package var logs: SignalExport?
  package var metrics: SignalExport?
  package var deltaMetrics = false
  package var backgroundInactivityTimeout: TimeInterval?
  package var maxLifetime: TimeInterval?
  package var sampleRatio = 1.0
  package var traceRatio = 1.0
  package var ignoreUrls: [String] = []
  package var propagateTraceHeaderCorsUrls = everyUrl
  package var diskBuffering = true
  var sampler: any Sampler = Samplers.alwaysOn
  var spanProcessors: [any SpanProcessor] = []
  var logRecordProcessors: (any LogRecordProcessor) -> [any LogRecordProcessor] = { [$0] }
  var views: [(InstrumentSelector, View)] = []
  var spanLimits = SpanLimits()
  var logRecordLimits = LogLimits()
  var propagators: (any ContextPropagators)?
  var signals: [SignalExport] { [traces, logs, metrics].compactMap { $0 } }
  package init() {}
}

package struct InitResult: Equatable {
  package var alreadyInitialized: Bool
  package var testMode: Bool
  package var error: String?
}

func validateTraceRatio(_ ratio: Double) -> String? {
  (0...1).contains(ratio) ? nil : "invalid traceRatio \(ratio): expected 0 to 1"
}
