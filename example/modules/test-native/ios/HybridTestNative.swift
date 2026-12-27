import Foundation
import NitroModules
import OpenTelemetryApi
import React
import ReactNativeOpenTelemetryCore

class HybridTestNative: HybridTestNativeSpec {
  func doWork(traceparent: String, start: [Double], end: [Double]) throws -> String {
    let b = RNOtel.tracer("test-native").spanBuilder(spanName: "native.work").setStartTime(time: date(start))
    if let parent = RNOtel.contextFrom(traceparent: traceparent) { b.setParent(parent) } else { b.setNoParent() }
    let span = b.startSpan()
    span.end(time: date(end))
    return RNOtel.traceparentOf(span)
  }

  func request(url: String, traceparent: String) throws -> Promise<String> {
    guard let url = URL(string: url) else { throw URLError(.badURL) }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    let send = { [request] in String(decoding: try await URLSession.shared.data(for: request).0, as: UTF8.self) }
    guard let parent = RNOtel.contextFrom(traceparent: traceparent) else { return .async { try await send() } }
    let parentSpan = DefaultTracer.instance.spanBuilder(spanName: "").setParent(parent).startSpan()
    return .async { try await OpenTelemetry.instance.contextProvider.withActiveSpan(parentSpan, send) }
  }

  func count(meter: String, name: String, value: Double, attributes: Dictionary<String, String>) throws {
    var counter = RNOtel.meter(meter).counterBuilder(name: name).build()
    counter.add(value: Int(value), attributes: attributes.mapValues(AttributeValue.string))
  }

  func log(scope: String, body: String, traceparent: String?) throws {
    let emit = { RNOtel.logger(scope).logRecordBuilder().setSeverity(.info).setBody(.string(body)).emit() }
    if let traceparent, let parent = RNOtel.contextFrom(traceparent: traceparent) {
      let span = DefaultTracer.instance.spanBuilder(spanName: "").setParent(parent).startSpan()
      OpenTelemetry.instance.contextProvider.withActiveSpan(span, emit)
    } else {
      emit()
    }
  }

  func reload() throws {
    DispatchQueue.main.async { RCTTriggerReloadCommandListeners("verify") }
  }

  func crash(kind: String) throws {
    DispatchQueue.main.async {
      switch kind {
      case "exception":
        NSException(name: .rangeException, reason: "crash").perform(#selector(NSException.raise as (NSException) -> () -> Void), with: nil, afterDelay: 0)
      case "signal": abort()
      default: fatalError(kind, file: "TestNative", line: 1)
      }
    }
  }

  private func date(_ t: [Double]) -> Date { Date(timeIntervalSince1970: t[0] + t[1] / 1e9) }
}
