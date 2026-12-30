import Foundation
import OpenTelemetryApi
import UIKit

public final class LifecycleInstrumentation: RNOtelInstrumentation {
  public let name = "lifecycle"
  private var state: String?

  public init() {}

  public func install() {
    on(UIApplication.willEnterForegroundNotification) { self.enter("foreground") }
    on(UIApplication.didEnterBackgroundNotification) { self.enter("background") }
    DispatchQueue.main.async {
      if UIApplication.shared.applicationState != .background { self.enter("foreground") }
    }
  }

  private func enter(_ state: String) {
    guard state != self.state else { return }
    self.state = state
    RNOtel.logger("\(distroName)/\(name)").logRecordBuilder()
      .setEventName("device.app.lifecycle")
      .setTimestamp(Date())
      .setAttributes(["ios.app.state": .string(state)])
      .emit()
  }
}
