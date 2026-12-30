import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk
import Sessions

package struct AppSession {
  package let id: String
  package let previousId: String?
  package let startTime: Date
  package let sampled: Bool

  var attributes: [String: AttributeValue] {
    var attributes = ["session.id": AttributeValue.string(id)]
    attributes["session.previous_id"] = previousId.map(AttributeValue.string)
    return attributes
  }
}

private struct OneLaunch: SessionPersistence {
  func read() -> Data? { nil }
  func write(_ data: Data) -> Bool { true }
  func clear() -> Bool { true }
}

package final class SessionTracker: SpanProcessor, @unchecked Sendable {
  package let isStartRequired = true
  package let isEndRequired = false
  package let maxLifetime: TimeInterval
  private let manager: SessionManager
  private let lock = NSLock()
  private var backgroundedAt: Date?
  private var wasBackgrounded = false
  package var leftForeground: Bool { lock.withLock { wasBackgrounded } }
  private let backgroundInactivityTimeout: TimeInterval
  private let sequence = SequentialIds(prefix: "0c")
  private let sampleRatio: Double
  private var decisions: [String: Bool] = [:]
  private var testIds: [String: String]?

  init(backgroundInactivityTimeout: TimeInterval, maxLifetime: TimeInterval, sampleRatio: Double, testMode: Bool) {
    self.maxLifetime = maxLifetime
    self.sampleRatio = sampleRatio
    self.backgroundInactivityTimeout = backgroundInactivityTimeout
    manager = try! SessionManager(configuration: SessionConfig(sessionTimeout: TimeInterval(Int32.max), maxLifetime: maxLifetime),
                                  persistence: OneLaunch())
    SessionManagerProvider.register(sessionManager: manager)
    testIds = testMode ? [:] : nil
  }

  func onBackground() {
    lock.withLock {
      backgroundedAt = Date()
      wasBackgrounded = true
    }
  }

  func onForeground() {
    let at = lock.withLock { () -> Date? in
      defer { backgroundedAt = nil }
      return backgroundedAt
    }
    if let at, Date().timeIntervalSince(at) >= backgroundInactivityTimeout { manager.resetSession() }
  }

  package func current() -> AppSession {
    let s = manager.getSession()
    return lock.withLock {
      AppSession(id: reported(s.id), previousId: s.previousId.map(reported), startTime: s.startTime, sampled: isSampled(s.id))
    }
  }

  private func isSampled(_ id: String) -> Bool {
    let sampled = decisions[id] ?? (Double.random(in: 0..<1) < sampleRatio)
    decisions[id] = sampled
    return sampled
  }

  func reportedIds(_ attributes: [String: AttributeValue]) -> [String: AttributeValue] {
    var attributes = attributes
    for key in ["session.id", "session.previous_id"] {
      if case let .string(id)? = attributes[key] { attributes[key] = .string(lock.withLock { reported(id) }) }
    }
    return attributes
  }

  private func reported(_ id: String) -> String {
    guard let known = testIds else { return id }
    let testId = known[id] ?? sequence.generateTraceId().hexString
    testIds?[id] = testId
    return testId
  }

  package func onStart(parentContext: SpanContext?, span: ReadableSpan) {
    span.setAttributes(current().attributes)
  }

  package func onEnd(span: ReadableSpan) {}
  package func shutdown(explicitTimeout: TimeInterval?) {}
  package func forceFlush(timeout: TimeInterval?) {}
}
