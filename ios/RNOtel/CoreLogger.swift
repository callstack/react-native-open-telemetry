import Foundation
import OpenTelemetryApi
import OpenTelemetrySdk

final class CoreLogger: Logger {
  private let core: OtelCore
  private let scope: InstrumentationScopeInfo

  init(core: OtelCore, name: String, version: String?) {
    self.core = core
    scope = InstrumentationScopeInfo(name: name, version: version)
  }

  func logRecordBuilder() -> LogRecordBuilder { Builder(core: core, scope: scope) }

  func eventBuilder(name: String) -> EventBuilder {
    Builder(core: core, scope: scope).setEventName(name)
  }

  private final class Builder: EventBuilder {
    private let core: OtelCore
    private let scope: InstrumentationScopeInfo
    private var timestamp: Date?
    private var observedTimestamp: Date?
    private var spanContext: SpanContext?
    private var severity: Severity?
    private var body: AttributeValue?
    private var attributes: [String: AttributeValue] = [:]
    private var eventName: String?

    init(core: OtelCore, scope: InstrumentationScopeInfo) {
      self.core = core
      self.scope = scope
    }

    func setTimestamp(_ timestamp: Date) -> Self {
      self.timestamp = timestamp
      return self
    }

    func setObservedTimestamp(_ observed: Date) -> Self {
      observedTimestamp = observed
      return self
    }

    func setSpanContext(_ context: SpanContext) -> Self {
      spanContext = context
      return self
    }

    func setSeverity(_ severity: Severity) -> Self {
      self.severity = severity
      return self
    }

    func setBody(_ body: AttributeValue) -> Self {
      self.body = body
      return self
    }

    func setAttributes(_ attributes: [String: AttributeValue]) -> Self {
      self.attributes.merge(attributes) { _, new in new }
      return self
    }

    func setEventName(_ eventName: String) -> Self {
      self.eventName = eventName
      return self
    }

    func emit() {
      let now = timestamp ?? Date()
      let stamped = GlobalAttributes.shared.attributes
        .merging(core.sessions.current().attributes) { $1 }
        .merging(attributes) { $1 }
      let context = spanContext ?? OpenTelemetry.instance.contextProvider.activeSpan?.context
      core.handOffLogs([ReadableLogRecord(resource: core.resource, instrumentationScopeInfo: scope, timestamp: now,
                                          observedTimestamp: observedTimestamp ?? now, spanContext: context,
                                          severity: severity, body: body, attributes: stamped, eventName: eventName)])
    }
  }
}
