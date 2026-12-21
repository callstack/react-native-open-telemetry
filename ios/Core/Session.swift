import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk
import Sessions
import UIKit

package struct AppSession {
  package let id: String
  package let previousId: String?
  package let startTime: Date
}

package final class SessionTracker: SpanProcessor, @unchecked Sendable {
  package let isStartRequired = true
  package let isEndRequired = false
  package let maxLifetime: TimeInterval
  private let manager: SessionManager
  private let lock = NSLock()
  private var backgroundedAt: Date?
  private let backgroundInactivityTimeout: TimeInterval
  private var testIds: [String: String]?
  private var observers: [NSObjectProtocol] = []

  init(backgroundInactivityTimeout: TimeInterval, maxLifetime: TimeInterval, testMode: Bool) {
    self.maxLifetime = maxLifetime
    self.backgroundInactivityTimeout = backgroundInactivityTimeout
    manager = SessionManager(configuration: SessionConfig(sessionTimeout: TimeInterval(Int32.max), maxLifetime: maxLifetime,
                                                          restorePersistedSession: false))
    manager.endSession()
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
    return lock.withLock { AppSession(id: reported(s.id), previousId: s.previousId.map(reported), startTime: s.startTime) }
  }

  private func reported(_ id: String) -> String {
    guard testIds != nil else { return id }
    if let known = testIds?[id] { return known }
    let n = String(testIds!.count + 1)
    let seq = "0c" + String(repeating: "0", count: 30 - n.count) + n
    testIds?[id] = seq
    return seq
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
