import Foundation
import UIKit

func on(_ notification: Notification.Name, _ action: @escaping () -> Void) {
  _ = NotificationCenter.default.addObserver(forName: notification, object: nil, queue: nil) { _ in action() }
}

package final class AppLifecycle {
  private var core: OtelCore? { OtelCore.instance }

  package init() {}

  package func observe() {
    on(UIApplication.willEnterForegroundNotification) {
      self.core?.sessions.onForeground()
    }
    on(UIApplication.didEnterBackgroundNotification) {
      self.core?.sessions.onBackground()
      self.flush()
    }
    on(UIApplication.willResignActiveNotification, flush)
  }

  private func flush() {
    let app = UIApplication.shared
    var task = UIBackgroundTaskIdentifier.invalid
    let end = { if task != .invalid { app.endBackgroundTask(task); task = .invalid } }
    task = app.beginBackgroundTask(withName: "RNOtel flush", expirationHandler: end)
    DispatchQueue.main.async {
      DispatchQueue.global(qos: .utility).async {
        self.core?.flush(timeoutMs: 10_000)
        DispatchQueue.main.async(execute: end)
      }
    }
  }
}
