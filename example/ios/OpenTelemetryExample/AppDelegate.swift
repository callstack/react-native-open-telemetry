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
  if testOption("start") == "later" { return }
  RNOtel.start { c in
    c.serviceName = "verify"
    c.serviceVersion = testOption("service-version")
    c.traceRatio = testOption("trace-ratio").flatMap(Double.init) ?? 1
    c.ignoreUrls = ["*/echo?ignored"]
    if let url = testOption("propagate-urls") { c.propagateTraceHeaderCorsUrls = [url] }
    c.session = .init(sampleRatio: testOption("session-sample-ratio").flatMap(Double.init) ?? 1)
    c.diskBuffering = .init(enabled: testOption("disk-buffering") != "off")
    let listed = testOption("instrumentations")?.split(separator: ",").map(String.init)
    c.instrumentations = [NetworkInstrumentation(), LifecycleInstrumentation(), CrashInstrumentation(), AnrInstrumentation(), AppStartInstrumentation(), SessionInstrumentation()]
    c.instrumentations.removeAll { listed?.contains($0.name) == false }
    c.export = .init(headers: ["x-api-key": "test"],
                     timeout: testOption("timeout").flatMap { Double($0.dropLast()) },
                     traces: .init(url: testOption("export-url") ?? "http://localhost:4318/v1/traces"),
                     logs: testOption("logs") == "off" ? nil : .init(url: "http://localhost:4318/v1/logs"),
                     metrics: testOption("metrics") == "off"
                       ? nil : .init(url: "http://localhost:4318/v1/metrics", headers: ["x-dataset": "test"],
                                      compression: testOption("metrics-compression"),
                                      temporalityPreference: testOption("temporality") == "delta" ? .delta : .cumulative))
  }
  _ = RNOtel.tracer("opentelemetry.example")
  if testOption("observable-counter") == "on" {
    _ = RNOtel.meter("shop.native").counterBuilder(name: "native.total").ofDoubles().buildWithCallback { $0.record(value: 10) }
  }
}

private func testOption(_ name: String) -> String? {
  #if OTEL_TEST_MODE
    let prefix = "--otel-\(name)="
    return ProcessInfo.processInfo.arguments.first { $0.hasPrefix(prefix) }.map { String($0.dropFirst(prefix.count)) }
  #else
    return nil
  #endif
}
