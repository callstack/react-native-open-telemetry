import Foundation
import NitroModules
import OpenTelemetryApi
import React
import ReactNativeOpenTelemetryCore
import UIKit

class HybridTestNative: HybridTestNativeSpec {
  func doWork(traceparent: String, start: [Double], end: [Double]) throws -> String {
    let b = OpenTelemetry.instance.tracerProvider.get(instrumentationName: "test-native", instrumentationVersion: nil).spanBuilder(spanName: "native.work").setStartTime(time: date(start))
    if let parent = RNOtel.contextFrom(traceparent: traceparent) { b.setParent(parent) } else { b.setNoParent() }
    let span = b.startSpan()
    span.end(time: date(end))
    return RNOtel.traceparentOf(span)
  }

  func doNestedWork(name: String, start: [Double], end: [Double]) throws {
    let tracer = RNOtel.tracer("test-native")
    let span = tracer.spanBuilder(spanName: name).setNoParent().setStartTime(time: date(start)).startSpan()
    span.setAttribute(key: "note", value: String(repeating: "x", count: 50))
    for event in ["first", "second"] { span.addEvent(name: event, timestamp: date(start)) }
    tracer.spanBuilder(spanName: "\(name).child").setParent(span).setStartTime(time: date(start)).startSpan().end(time: date(end))
    span.end(time: date(end))
    var histogram = RNOtel.meter("test-native").histogramBuilder(name: "\(name).duration").setExplicitBucketBoundariesAdvice([10]).build()
    histogram.record(value: 7)
  }

  func request(url: String, traceparent: String) throws -> Promise<String> {
    guard let url = URL(string: url) else { throw URLError(.badURL) }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    let baggage = OpenTelemetry.instance.baggageManager.baggageBuilder().put(key: EntryKey(name: "tenant")!, value: EntryValue(string: "acme")!, metadata: nil).build()
    let send = { [request] () async throws -> String in
      try await OpenTelemetry.instance.contextProvider.withActiveBaggage(baggage) {
        String(decoding: try await URLSession.shared.data(for: request).0, as: UTF8.self)
      }
    }
    guard let parent = RNOtel.contextFrom(traceparent: traceparent) else { return .async { try await send() } }
    let parentSpan = DefaultTracer.instance.spanBuilder(spanName: "").setParent(parent).startSpan()
    return .async { try await OpenTelemetry.instance.contextProvider.withActiveSpan(parentSpan, send) }
  }

  func count(meter: String, name: String, value: Double, attributes: Dictionary<String, String>) throws {
    var counter = RNOtel.meter(meter).counterBuilder(name: name).build()
    counter.add(value: Int(value), attributes: attributes.mapValues(AttributeValue.string))
  }

  func log(scope: String, body: String, traceparent: String) throws {
    let span = DefaultTracer.instance.spanBuilder(spanName: "").setParent(RNOtel.contextFrom(traceparent: traceparent)!).startSpan()
    OpenTelemetry.instance.contextProvider.withActiveSpan(span) {
      RNOtel.logger(scope).logRecordBuilder().setSeverity(.info).setBody(.string(body)).setAttributes(["order.id": .string("own")]).emit()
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
      case "freeze": sleep(.max)
      case "freeze 4": sleep(4)
      case "freeze in background":
        _ = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { _ in
          let task = UIApplication.shared.beginBackgroundTask()
          DispatchQueue.main.async {
            sleep(7)
            UIApplication.shared.endBackgroundTask(task)
          }
        }
      default: fatalError(kind, file: "TestNative", line: 1)
      }
    }
  }

  private func date(_ t: [Double]) -> Date { Date(timeIntervalSince1970: t[0] + t[1] / 1e9) }
}
