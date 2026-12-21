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
  package init(serviceName: String, serviceVersion: String? = nil, resourceAttributes: [String: AttributeValue] = [:],
               exportUrl: String, exportHeaders: [String: String] = [:],
               backgroundInactivityTimeout: TimeInterval? = nil, maxLifetime: TimeInterval? = nil) {
    self.serviceName = serviceName; self.serviceVersion = serviceVersion; self.resourceAttributes = resourceAttributes
    self.exportUrl = exportUrl; self.exportHeaders = exportHeaders
    self.backgroundInactivityTimeout = backgroundInactivityTimeout; self.maxLifetime = maxLifetime
  }
}

package struct InitResult: Equatable {
  package var alreadyInitialized: Bool
  package var testMode: Bool
  package var error: String? = nil
}
