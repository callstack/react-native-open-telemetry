import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk

package final class GlobalAttributes: SpanProcessor, @unchecked Sendable {
  package static let shared = GlobalAttributes()
  private let lock = NSLock()
  private var current: [String: AttributeValue] = [:]
  package let isStartRequired = true
  package let isEndRequired = false

  var attributes: [String: AttributeValue] { lock.withLock { current } }

  @discardableResult
  package func update(set: [String: AttributeValue], remove: [String]) -> [String: AttributeValue] {
    lock.withLock {
      for key in remove { current[key] = nil }
      current.merge(set) { _, new in new }
      return current
    }
  }

  package func onStart(parentContext: SpanContext?, span: ReadableSpan) {
    span.setAttributes(attributes)
  }

  package func onEnd(span: ReadableSpan) {}
  package func shutdown(explicitTimeout: TimeInterval?) {}
  package func forceFlush(timeout: TimeInterval?) {}
}
