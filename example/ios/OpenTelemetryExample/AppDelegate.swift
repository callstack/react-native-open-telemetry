import ReactNativeOpenTelemetryCore
import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    startOtel()
    if testOption("crash-at-launch") != nil { abort() }
    return true
  }
}

func startOtel() {
  if testOption("declined-before-start") != nil { RNOtel.disable() }
  RNOtel.start { c in
    c.serviceName = "verify"
    c.serviceVersion = testOption("service-version")
    c.traceRatio = testOption("trace-ratio").flatMap(Double.init) ?? 1
    c.enabled = testOption("enabled") != "off"
    c.ignoreUrls = ["*/echo?ignored"]
    if let url = testOption("propagate-urls") { c.propagateTraceHeaderCorsUrls = [url] }
    c.session = .init(sampleRatio: testOption("session-sample-ratio").flatMap(Double.init) ?? 1)
    c.diskBuffering = .init(enabled: testOption("disk-buffering") != "off")
    c.export = .init(headers: ["x-api-key": "test"],
                     traces: .init(url: testOption("export-url") ?? "http://localhost:4318/v1/traces"),
                     logs: testOption("logs") == "off" ? nil : .init(url: "http://localhost:4318/v1/logs"),
                     metrics: testOption("metrics") == "off"
                       ? nil : .init(url: "http://localhost:4318/v1/metrics", headers: ["x-dataset": "test"]))
  }
  if testOption("accepted-at-launch") != nil { RNOtel.enable() }
  _ = RNOtel.tracer("opentelemetry.example")
}

private func testOption(_ name: String) -> String? {
  #if OTEL_TEST_MODE
    let prefix = "--otel-\(name)="
    return ProcessInfo.processInfo.arguments.first { $0.hasPrefix(prefix) }.map { String($0.dropFirst(prefix.count)) }
  #else
    return nil
  #endif
}
