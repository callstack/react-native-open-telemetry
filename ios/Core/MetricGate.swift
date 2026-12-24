import OpenTelemetryApi
import OpenTelemetrySdk

private let whileOff = "RNOtel.off"

private final class MarkWhileOff: AttributeProcessor {
  let sessions: SessionTracker
  init(_ sessions: SessionTracker) { self.sessions = sessions }

  func process(incoming: [String: AttributeValue]) -> [String: AttributeValue] {
    sessions.isEnabled ? incoming : [whileOff: .bool(true)]
  }
}

private struct UnmarkedAggregator: Aggregator {
  let next: Aggregator

  func diff(previousCumulative: PointData, currentCumulative: PointData) throws -> PointData {
    try next.diff(previousCumulative: previousCumulative, currentCumulative: currentCumulative)
  }

  func toPoint(measurement: OpenTelemetrySdk.Measurement) throws -> PointData { try next.toPoint(measurement: measurement) }

  func createHandle() -> AggregatorHandle { next.createHandle() }

  func toMetricData(resource: Resource, scope: InstrumentationScopeInfo, descriptor: MetricDescriptor, points: [PointData],
                    temporality: AggregationTemporality) -> MetricData {
    let recorded = points.filter { $0.attributes[whileOff] == nil }
    return recorded.isEmpty ? .empty
      : next.toMetricData(resource: resource, scope: scope, descriptor: descriptor, points: recorded, temporality: temporality)
  }
}

private final class UnmarkedAggregation: Aggregation {
  private let next = Aggregations.defaultAggregation()

  func createAggregator(descriptor: InstrumentDescriptor, exemplarFilter: ExemplarFilter) -> Aggregator {
    UnmarkedAggregator(next: next.createAggregator(descriptor: descriptor, exemplarFilter: exemplarFilter))
  }

  func isCompatible(with descriptor: InstrumentDescriptor) -> Bool { next.isCompatible(with: descriptor) }
}

func viewRecordingWhileEnabled(_ sessions: SessionTracker) -> View {
  View.builder().withAggregation(aggregation: UnmarkedAggregation()).withAttributeProcessor(processor: MarkWhileOff(sessions)).build()
}
