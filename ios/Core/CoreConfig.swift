import Foundation
import OpenTelemetryApi

package struct CoreConfig {
  var serviceName: String
  var serviceVersion: String? = nil
  var resourceAttributes: [String: AttributeValue] = [:]
  var exportUrl: String
  var exportHeaders: [String: String] = [:]
  var backgroundInactivityTimeout: TimeInterval
  var maxLifetime: TimeInterval
  package init(serviceName: String, serviceVersion: String? = nil, resourceAttributes: [String: AttributeValue] = [:],
               exportUrl: String, exportHeaders: [String: String] = [:],
               backgroundInactivityTimeout: TimeInterval? = nil, maxLifetime: TimeInterval? = nil) {
    self.serviceName = serviceName; self.serviceVersion = serviceVersion; self.resourceAttributes = resourceAttributes
    self.exportUrl = exportUrl; self.exportHeaders = exportHeaders
    self.backgroundInactivityTimeout = backgroundInactivityTimeout ?? 15 * 60
    self.maxLifetime = maxLifetime ?? 4 * 60 * 60
  }
}

package struct InitResult: Equatable {
  package var alreadyInitialized: Bool
  package var testMode: Bool
  package var error: String? = nil
}
