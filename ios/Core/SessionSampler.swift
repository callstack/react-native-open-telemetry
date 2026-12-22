import OpenTelemetryApi
import OpenTelemetrySdk

final class SessionSampler: Sampler {
  private let sessions: SessionTracker
  private let traces: any Sampler
  init(sessions: SessionTracker, traces: any Sampler) { self.sessions = sessions; self.traces = traces }

  func shouldSample(parentContext: SpanContext?, traceId: TraceId, name: String, kind: SpanKind,
                    attributes: [String: AttributeValue], parentLinks: [SpanData.Link]) -> any Decision {
    (sessions.current().sampled ? traces : Samplers.alwaysOff)
      .shouldSample(parentContext: parentContext, traceId: traceId, name: name, kind: kind,
                    attributes: attributes, parentLinks: parentLinks)
  }

  var description: String { "SessionSampler{\(traces.description)}" }
}
