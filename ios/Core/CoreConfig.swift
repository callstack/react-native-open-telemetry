import Foundation
import OpenTelemetryApi
import OpenTelemetryProtocolExporterCommon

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
  var serviceName: String
  var serviceVersion: String? = nil
  var resourceAttributes: [String: AttributeValue] = [:]
  var traces: SignalExport?
  var logs: SignalExport?
  var metrics: SignalExport?
  var deltaMetrics = false
  var signals: [SignalExport] { [traces, logs, metrics].compactMap { $0 } }
  var backgroundInactivityTimeout: TimeInterval? = nil
  var maxLifetime: TimeInterval? = nil
  var sampleRatio = 1.0
  var traceRatio = 1.0
  var ignoreUrls: [String] = []
  var propagateTraceHeaderCorsUrls = everyUrl
  var diskBuffering = true
  package init(serviceName: String, serviceVersion: String? = nil, resourceAttributes: [String: AttributeValue] = [:],
               traces: SignalExport? = nil, logs: SignalExport? = nil, metrics: SignalExport? = nil,
               deltaMetrics: Bool = false,
               backgroundInactivityTimeout: TimeInterval? = nil, maxLifetime: TimeInterval? = nil,
               sampleRatio: Double = 1, traceRatio: Double = 1,
               ignoreUrls: [String] = [], propagateTraceHeaderCorsUrls: [String] = everyUrl, diskBuffering: Bool = true) {
    self.serviceName = serviceName; self.serviceVersion = serviceVersion; self.resourceAttributes = resourceAttributes
    self.traces = traces; self.logs = logs; self.metrics = metrics
    self.deltaMetrics = deltaMetrics
    self.backgroundInactivityTimeout = backgroundInactivityTimeout; self.maxLifetime = maxLifetime
    self.sampleRatio = sampleRatio; self.traceRatio = traceRatio
    self.ignoreUrls = ignoreUrls; self.propagateTraceHeaderCorsUrls = propagateTraceHeaderCorsUrls
    self.diskBuffering = diskBuffering
  }
}

package struct InitResult: Equatable {
  package var alreadyInitialized: Bool
  package var testMode: Bool
  package var error: String? = nil
  package var traceRatio = 1.0
  package var ignoreUrls: [String] = []
  package var propagateTraceHeaderCorsUrls = everyUrl
  package var logs = false
  package var metrics = false
  package var deltaMetrics = false
}

func validateTraceRatio(_ ratio: Double) -> String? {
  (0...1).contains(ratio) ? nil : "invalid traceRatio \(ratio): expected 0 to 1"
}
