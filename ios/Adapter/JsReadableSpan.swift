import Foundation
import NitroModules
import OpenTelemetryApi
import OpenTelemetrySdk

func int(_ d: Double) -> Int { Int(exactly: d.rounded(.towardZero)) ?? 0 }

private func isLong(_ v: Double) -> Bool { v == v.rounded() && v >= -9.223372036854775807E18 && v < 9.223372036854775807E18 }

func attributes(of list: [SeamAttribute]) -> [String: AttributeValue] {
  var out = [String: AttributeValue](minimumCapacity: list.count)
  for a in list {
    switch a.value {
    case let .first(v): out[a.key] = .bool(v)
    case let .second(v): out[a.key] = .boolArray(v)
    case let .third(v): out[a.key] = .stringArray(v)
    case let .fourth(v): out[a.key] = v.allSatisfy(isLong) ? .intArray(v.map { Int($0) }) : .doubleArray(v)
    case let .fifth(v): out[a.key] = .string(v)
    case let .sixth(v): out[a.key] = isLong(v) ? .int(Int(v)) : .double(v)
    }
  }
  return out
}

func bodyValue(_ v: Any?) -> AttributeValue? {
  switch v {
  case let x as String: return .string(x)
  case let x as Bool: return .bool(x)
  case let x as Double: return isLong(x) ? .int(Int(x)) : .double(x)
  case let x as [Any?]: return .array(AttributeArray(values: x.compactMap(bodyValue)))
  case let x as [String: Any?]: return .set(AttributeSet(labels: x.compactMapValues(bodyValue)))
  default: return nil
  }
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
                    severity: Severity(rawValue: int(log.severity)), body: log.body.flatMap { bodyValue($0.getAny(key: "value")) },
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
    let parent = span.parentSpanId.map {
      SpanContext.create(traceId: context.traceId, spanId: SpanId(fromHexString: $0), traceFlags: context.traceFlags, traceState: context.traceState)
    }
    let end = date(span.end)
    let sdk = SpanSdk.startSpan(context: context, name: span.name, instrumentationScopeInfo: instrumentationScopeInfo,
                                kind: kind, parentContext: parent, hasRemoteParent: false, spanLimits: SpanLimits(),
                                spanProcessor: MultiSpanProcessor(spanProcessors: []), clock: FixedClock(now: end),
                                resource: resource, attributes: dict, links: [], totalRecordedLinks: 0,
                                startTime: date(span.start))
    sdk.status = status
    sdk.end(time: end)
    var data = sdk.toSpanData()
    data.settingLinks(span.links.map { SpanData.Link(context: spanContext($0.context), attributes: attributes(of: $0.attributes)) })
    data.settingEvents(span.events.map { SpanData.Event(name: $0.name, timestamp: date($0.time), attributes: attributes(of: $0.attributes)) })
    data.settingTotalAttributeCount(data.attributes.count + int(span.droppedAttributesCount))
    data.settingTotalRecordedEvents(data.events.count + int(span.droppedEventsCount))
    data.settingTotalRecordedLinks(data.links.count + int(span.droppedLinksCount))
    return data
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
