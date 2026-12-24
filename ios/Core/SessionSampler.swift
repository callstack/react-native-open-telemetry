import OpenTelemetryApi
import OpenTelemetrySdk

final class SessionSampler: Sampler {
  private let sessions: SessionTracker
  private let kept: any Sampler
  private let dropped = Samplers.parentBased(root: Samplers.alwaysOff)
  init(sessions: SessionTracker, traces: any Sampler) { self.sessions = sessions; kept = Samplers.parentBased(root: traces) }

  func shouldSample(parentContext: SpanContext?, traceId: TraceId, name: String, kind: SpanKind,
                    attributes: [String: AttributeValue], parentLinks: [SpanData.Link]) -> any Decision {
    (sessions.current().map { $0.sampled ? kept : dropped } ?? Samplers.alwaysOff)
      .shouldSample(parentContext: parentContext, traceId: traceId, name: name, kind: kind,
                    attributes: attributes, parentLinks: parentLinks)
  }

  var description: String { "SessionSampler{\(kept.description)}" }
}
