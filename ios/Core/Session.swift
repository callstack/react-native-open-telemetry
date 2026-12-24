import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk
import Sessions
import UIKit

package struct AppSession {
  package let id: String
  package let previousId: String?
  package let startTime: Date
  package let sampled: Bool
}

package final class SessionTracker: SpanProcessor, @unchecked Sendable {
  package let isStartRequired = true
  package let isEndRequired = false
  package let maxLifetime: TimeInterval
  private let manager: SessionManager
  private let lock = NSLock()
  private var backgroundedAt: Date?
  private let backgroundInactivityTimeout: TimeInterval
  private let sequence = SequentialIds(prefix: "0c")
  private let sampleRatio: Double
  private var decisions: [String: Bool] = [:]
  private var testIds: [String: String]?
  private var observers: [NSObjectProtocol] = []

  init(backgroundInactivityTimeout: TimeInterval, maxLifetime: TimeInterval, sampleRatio: Double, testMode: Bool) {
    self.maxLifetime = maxLifetime
    self.sampleRatio = sampleRatio
    self.backgroundInactivityTimeout = backgroundInactivityTimeout
    manager = SessionManager(configuration: SessionConfig(sessionTimeout: TimeInterval(Int32.max), maxLifetime: maxLifetime,
                                                          restorePersistedSession: false))
    manager.endSession()
    SessionManagerProvider.register(sessionManager: manager)
    testIds = testMode ? [:] : nil
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { [weak self] _ in
        self?.onBackground()
      },
      center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { [weak self] _ in
        self?.onForeground()
      },
    ]
  }

  private func onBackground() {
    lock.withLock { backgroundedAt = Date() }
  }

  private func onForeground() {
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

  func reportedId(_ id: String) -> String { lock.withLock { reported(id) } }

  private func reported(_ id: String) -> String {
    guard let known = testIds else { return id }
    let testId = known[id] ?? sequence.generateTraceId().hexString
    testIds?[id] = testId
    return testId
  }

  package func onStart(parentContext: SpanContext?, span: ReadableSpan) {
    let s = current()
    span.setAttribute(key: "session.id", value: s.id)
    if let p = s.previousId { span.setAttribute(key: "session.previous_id", value: p) }
  }

  package func onEnd(span: ReadableSpan) {}
  package func shutdown(explicitTimeout: TimeInterval?) {}
  package func forceFlush(timeout: TimeInterval?) {}
}
