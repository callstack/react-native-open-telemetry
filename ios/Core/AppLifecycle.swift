import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk
import UIKit

package final class AppLifecycle {
  private let core: OtelCore
  private var state: String?

  package init(core: OtelCore) { self.core = core }

  package func observe() {
    on(UIApplication.willEnterForegroundNotification) {
      self.core.sessions.onForeground()
      self.enter("foreground")
    }
    on(UIApplication.didEnterBackgroundNotification) {
      self.core.sessions.onBackground()
      self.enter("background")
      self.flush()
    }
    on(UIApplication.willResignActiveNotification, flush)
    DispatchQueue.main.async {
      if UIApplication.shared.applicationState != .background { self.enter("foreground") }
    }
  }

  private func on(_ notification: Notification.Name, _ action: @escaping () -> Void) {
    _ = NotificationCenter.default.addObserver(forName: notification, object: nil, queue: nil) { _ in action() }
  }

  private func enter(_ state: String) {
    guard state != self.state else { return }
    self.state = state
    guard let session = core.sessions.current() else { return }
    let attributes = GlobalAttributes.shared.attributes
      .merging(session.attributes) { $1 }
      .merging(["ios.app.state": .string(state)]) { $1 }
    let now = Date()
    core.handOffLogs([ReadableLogRecord(resource: core.resource, instrumentationScopeInfo: .init(name: "\(distroName)/lifecycle"),
                                        timestamp: now, observedTimestamp: now, attributes: attributes, eventName: "device.app.lifecycle")])
  }

  private func flush() {
    let app = UIApplication.shared
    var task = UIBackgroundTaskIdentifier.invalid
    let end = { if task != .invalid { app.endBackgroundTask(task); task = .invalid } }
    task = app.beginBackgroundTask(withName: "RNOtel flush", expirationHandler: end)
    DispatchQueue.global(qos: .utility).async {
      self.core.flush(timeoutMs: 10_000)
      DispatchQueue.main.async(execute: end)
    }
  }
}
