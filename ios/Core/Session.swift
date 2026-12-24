import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk
import Sessions

package struct AppSession {
  package let id: String
  package let previousId: String?
  package let sampled: Bool

  var attributes: [String: AttributeValue] {
    var attributes = ["session.id": AttributeValue.string(id)]
    attributes["session.previous_id"] = previousId.map(AttributeValue.string)
    return attributes
  }
}

package final class SessionTracker: SpanProcessor, @unchecked Sendable {
  package let isStartRequired = true
  package let isEndRequired = false
  private let manager: SessionManager
  private let lock = NSLock()
  private var enabled = false
  package var isEnabled: Bool { lock.withLock { enabled } }
  private var backgroundedAt: Date?
  private var interrupted = false
  package var startInterrupted: Bool { lock.withLock { interrupted } }
  private let backgroundInactivityTimeout: TimeInterval
  private let sequence = SequentialIds(prefix: "0c")
  private let sampleRatio: Double
  private var decisions: [String: Bool] = [:]
  private var testIds: [String: String]?

  init(backgroundInactivityTimeout: TimeInterval, maxLifetime: TimeInterval, sampleRatio: Double, testMode: Bool) {
    self.sampleRatio = sampleRatio
    self.backgroundInactivityTimeout = backgroundInactivityTimeout
    manager = SessionManager(configuration: SessionConfig(sessionTimeout: TimeInterval(Int32.max), maxLifetime: maxLifetime,
                                                          restorePersistedSession: false))
    manager.endSession()
    SessionManagerProvider.register(sessionManager: manager)
    testIds = testMode ? [:] : nil
  }

  func setEnabled(_ enabled: Bool) {
    lock.withLock {
      self.enabled = enabled
      interrupted = interrupted || !enabled
    }
    manager.endSession()
  }

  func onBackground() {
    lock.withLock {
      backgroundedAt = Date()
      interrupted = true
    }
  }

  func onForeground() {
    let at = lock.withLock { () -> Date? in
      defer { backgroundedAt = nil }
      return backgroundedAt
    }
    if isEnabled, let at, Date().timeIntervalSince(at) >= backgroundInactivityTimeout { manager.resetSession() }
  }

  package func current() -> AppSession? {
    guard isEnabled else { return nil }
    let s = manager.getSession()
    return lock.withLock {
      AppSession(id: reported(s.id), previousId: s.previousId.map(reported), sampled: isSampled(s.id))
    }
  }

  private func isSampled(_ id: String) -> Bool {
    let sampled = decisions[id] ?? (Double.random(in: 0..<1) < sampleRatio)
    decisions[id] = sampled
    return sampled
  }

  func reportedId(_ id: String) -> String { lock.withLock { reported(id) } }

  private func reported(_ id: String) -> String {
    guard let known = testIds else { return id }
    let testId = known[id] ?? sequence.generateTraceId().hexString
    testIds?[id] = testId
    return testId
  }

  package func onStart(parentContext: SpanContext?, span: ReadableSpan) {
    if let session = current() { span.setAttributes(session.attributes) }
  }

  package func onEnd(span: ReadableSpan) {}
  package func shutdown(explicitTimeout: TimeInterval?) {}
  package func forceFlush(timeout: TimeInterval?) {}
}
