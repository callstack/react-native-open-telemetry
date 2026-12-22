import Foundation
import OpenTelemetryApi

package struct CoreConfig {
  var serviceName: String
  var serviceVersion: String? = nil
  var resourceAttributes: [String: AttributeValue] = [:]
  var exportUrl: String
  var exportHeaders: [String: String] = [:]
  var backgroundInactivityTimeout: TimeInterval? = nil
  var maxLifetime: TimeInterval? = nil
  var sampleRatio = 1.0
  var traceRatio = 1.0
  package init(serviceName: String, serviceVersion: String? = nil, resourceAttributes: [String: AttributeValue] = [:],
               exportUrl: String, exportHeaders: [String: String] = [:],
               backgroundInactivityTimeout: TimeInterval? = nil, maxLifetime: TimeInterval? = nil,
               sampleRatio: Double = 1, traceRatio: Double = 1) {
    self.serviceName = serviceName; self.serviceVersion = serviceVersion; self.resourceAttributes = resourceAttributes
    self.exportUrl = exportUrl; self.exportHeaders = exportHeaders
    self.backgroundInactivityTimeout = backgroundInactivityTimeout; self.maxLifetime = maxLifetime
    self.sampleRatio = sampleRatio; self.traceRatio = traceRatio
  }
}

package struct InitResult: Equatable {
  package var alreadyInitialized: Bool
  package var testMode: Bool
  package var error: String? = nil
  package var traceRatio = 1.0
}

func validateTraceRatio(_ ratio: Double) -> String? {
  (0...1).contains(ratio) ? nil : "invalid traceRatio \(ratio): expected 0 to 1"
}
