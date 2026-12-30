import OpenTelemetryApi
import OpenTelemetrySdk

final class SessionSampler: Sampler {
  private let sessions: SessionTracker
  private let traces: any Sampler
  private let sampler: any Sampler
  init(sessions: SessionTracker, traces: any Sampler, sampler: any Sampler) { self.sessions = sessions; self.traces = traces; self.sampler = sampler }

  func shouldSample(parentContext: SpanContext?, traceId: TraceId, name: String, kind: SpanKind,
                    attributes: [String: AttributeValue], parentLinks: [SpanData.Link]) -> any Decision {
    func decision(of sampler: any Sampler) -> any Decision {
      sampler.shouldSample(parentContext: parentContext, traceId: traceId, name: name, kind: kind, attributes: attributes, parentLinks: parentLinks)
    }
    let kept = sessions.current().sampled && decision(of: traces).isSampled
    return decision(of: kept ? sampler : Samplers.alwaysOff)
  }

  var description: String { "SessionSampler{\(traces.description),\(sampler.description)}" }
}
