import Foundation
import NitroModules
import OpenTelemetryApi
import OpenTelemetrySdk

func int(_ d: Double) -> Int { Int(exactly: d.rounded(.towardZero)) ?? 0 }

private func isLong(_ v: Double) -> Bool { v == v.rounded() && v >= -9.223372036854775807E18 && v < 9.223372036854775807E18 }

func attributeValue(_ v: AttrValue) -> AttributeValue {
  switch v {
  case let .first(x): return .bool(x)
  case let .second(x): return .boolArray(x)
  case let .third(x): return .stringArray(x)
  case let .fourth(x): return x.allSatisfy(isLong) ? .intArray(x.map { Int($0) }) : .doubleArray(x)
  case let .fifth(x): return .string(x)
  case let .sixth(x): return isLong(x) ? .int(Int(x)) : .double(x)
  }
}

func attributeValue(_ v: Variant_Bool__Bool___String___Double__String_Double) -> AttributeValue {
  switch v {
  case let .first(x): return .bool(x)
  case let .second(x): return .boolArray(x)
  case let .third(x): return .stringArray(x)
  case let .fourth(x): return x.allSatisfy(isLong) ? .intArray(x.map { Int($0) }) : .doubleArray(x)
  case let .fifth(x): return .string(x)
  case let .sixth(x): return isLong(x) ? .int(Int(x)) : .double(x)
  }
}

func attributes(of list: [SeamAttribute]) -> [String: AttributeValue] {
  var out = [String: AttributeValue](minimumCapacity: list.count)
  for a in list { out[a.key] = attributeValue(a.value) }
  return out
}

func seamValue(_ v: AttributeValue) -> AttrValue? {
  switch v {
  case let .string(x): return .fifth(x)
  case let .bool(x): return .first(x)
  case let .int(x): return .sixth(Double(x))
  case let .double(x): return .sixth(x)
  case let .stringArray(x): return .third(x)
  case let .boolArray(x): return .second(x)
  case let .intArray(x): return .fourth(x.map(Double.init))
  case let .doubleArray(x): return .fourth(x)
  default: return nil
  }
}

func date(_ t: [Double]) -> Date {
  Date(timeIntervalSince1970: (t.count > 0 ? t[0] : 0) + (t.count > 1 ? t[1] : 0) / 1e9)
}

private func spanKind(_ k: Int) -> SpanKind {
  switch k {
  case 1: return .server
  case 2: return .client
  case 3: return .producer
  case 4: return .consumer
  default: return .internal
  }
}

private func statusOf(_ s: SeamStatus) -> Status {
  switch int(s.code) {
  case 1: return .ok
  case 2: return .error(description: s.message ?? "")
  default: return .unset
  }
}

private func traceState(_ s: String?) -> TraceState {
  let entries = (s ?? "").split(separator: ",").compactMap { kv -> TraceState.Entry? in
    guard let i = kv.firstIndex(of: "=") else { return nil }
    return TraceState.Entry(key: kv[..<i].trimmingCharacters(in: .whitespaces),
                            value: kv[kv.index(after: i)...].trimmingCharacters(in: .whitespaces))
  }
  return TraceState(entries: entries) ?? TraceState()
}

private func spanContext(_ c: SeamSpanContext) -> SpanContext {
  SpanContext.create(traceId: TraceId(fromHexString: c.traceId), spanId: SpanId(fromHexString: c.spanId),
                     traceFlags: TraceFlags(fromByte: UInt8(truncatingIfNeeded: int(c.traceFlags))), traceState: traceState(c.traceState))
}

func scopeInfo(_ scope: SeamScope) -> InstrumentationScopeInfo {
  InstrumentationScopeInfo(name: scope.name, version: scope.version, schemaUrl: scope.schemaUrl,
                           attributes: attributes(of: scope.attributes))
}

func readableLogRecord(_ log: SeamLog, resource: Resource) -> ReadableLogRecord {
  ReadableLogRecord(resource: resource, instrumentationScopeInfo: scopeInfo(log.scope), timestamp: date(log.time),
                    observedTimestamp: date(log.observedTime), spanContext: log.context.map(spanContext),
                    severity: Severity(rawValue: int(log.severity)), body: log.body.flatMap { attributeValue($0) },
                    attributes: attributes(of: log.attributes), eventName: log.eventName)
}

private final class FixedClock: Clock {
  let now: Date
  init(now: Date) { self.now = now }
}

final class JsReadableSpan: ReadableSpan, @unchecked Sendable {
  private let span: SeamSpan
  private let resource: Resource
  let context: SpanContext

  init(_ span: SeamSpan, resource: Resource) {
    self.span = span
    self.resource = resource
    context = spanContext(span.context)
  }

  var kind: SpanKind { spanKind(int(span.kind)) }
  var isRecording: Bool { false }
  var hasEnded: Bool { true }
  var latency: TimeInterval { date(span.end).timeIntervalSince(date(span.start)) }
  var description: String { "JsReadableSpan{\(span.name)}" }
  var name: String { get { span.name } set {} }
  var status: Status { get { statusOf(span.status) } set {} }
  var instrumentationScopeInfo: InstrumentationScopeInfo { scopeInfo(span.scope) }

  func getAttributes() -> [String: AttributeValue] { attributes(of: span.attributes) }

  func toSpanData() -> SpanData {
    let attrs = getAttributes()
    var dict = AttributesDictionary(capacity: max(attrs.count, 1))
    dict.updateValues(attributes: attrs)
    let links = span.links.map { SpanData.Link(context: spanContext($0.context), attributes: attributes(of: $0.attributes)) }
    let events = span.events
    let parent = span.parentSpanId.map {
      SpanContext.create(traceId: context.traceId, spanId: SpanId(fromHexString: $0), traceFlags: context.traceFlags, traceState: context.traceState)
    }
    let end = date(span.end)
    let limits = SpanLimits()
      .settingEventCountLimit(UInt(max(events.count, 1)))
      .settingLinkCountLimit(UInt(max(links.count, 1)))
    let sdk = SpanSdk.startSpan(context: context, name: span.name, instrumentationScopeInfo: instrumentationScopeInfo,
                                kind: kind, parentContext: parent, hasRemoteParent: false, spanLimits: limits,
                                spanProcessor: MultiSpanProcessor(spanProcessors: []), clock: FixedClock(now: end),
                                resource: resource, attributes: dict, links: links, totalRecordedLinks: links.count,
                                startTime: date(span.start))
    for e in events {
      sdk.addEvent(name: e.name, attributes: attributes(of: e.attributes), timestamp: date(e.time))
    }
    sdk.status = status
    sdk.end(time: end)
    return sdk.toSpanData()
  }

  func setAttribute(key: String, value: AttributeValue?) {}
  func setAttributes(_ attributes: [String: AttributeValue]) {}
  func addEvent(name: String) {}
  func addEvent(name: String, timestamp: Date) {}
  func addEvent(name: String, attributes: [String: AttributeValue]) {}
  func addEvent(name: String, attributes: [String: AttributeValue], timestamp: Date) {}
  func addLink(spanContext: SpanContext, attributes: [String: AttributeValue]) {}
  func recordException(_ exception: SpanException) {}
  func recordException(_ exception: SpanException, timestamp: Date) {}
  func recordException(_ exception: SpanException, attributes: [String: AttributeValue]) {}
  func recordException(_ exception: SpanException, attributes: [String: AttributeValue], timestamp: Date) {}
  func end() {}
  func end(time: Date) {}
}
