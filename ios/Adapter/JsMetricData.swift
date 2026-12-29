import OpenTelemetryApi
import OpenTelemetrySdk

func metricData(of handedOff: [SeamScopeMetrics], resource: Resource) -> [MetricData] {
  handedOff.flatMap { scoped in
    let scope = scopeInfo(scoped.scope)
    return scoped.metrics.map { metricData($0, scope: scope, resource: resource) }
  }
}

private func metricData(_ m: SeamMetric, scope: InstrumentationScopeInfo, resource: Resource) -> MetricData {
  let temporality: AggregationTemporality = m.isDelta ? .delta : .cumulative
  switch m.kind {
  case .histogram:
    return .createHistogram(resource: resource, instrumentationScopeInfo: scope, name: m.name, description: m.description, unit: m.unit,
                            aggregationTemporality: temporality, points: m.points.compactMap(histogramPoint))
  case .sum where m.isLong:
    return .createLongSum(resource: resource, instrumentationScopeInfo: scope, name: m.name, description: m.description, unit: m.unit,
                          isMonotonic: m.isMonotonic, aggregationTemporality: temporality, points: m.points.compactMap(longPoint))
  case .sum:
    return .createDoubleSum(resource: resource, instrumentationScopeInfo: scope, name: m.name, description: m.description, unit: m.unit,
                            isMonotonic: m.isMonotonic, aggregationTemporality: temporality, points: m.points.compactMap(doublePoint))
  case .gauge where m.isLong:
    return .createLongGauge(resource: resource, instrumentationScopeInfo: scope, name: m.name, description: m.description, unit: m.unit,
                            points: m.points.compactMap(longPoint))
  case .gauge:
    return .createDoubleGauge(resource: resource, instrumentationScopeInfo: scope, name: m.name, description: m.description, unit: m.unit,
                              points: m.points.compactMap(doublePoint))
  }
}

private func longPoint(_ p: SeamPoint) -> LongPointData? {
  guard case let .first(value) = p.value else { return nil }
  return LongPointData(startEpochNanos: epochNanos(p.start), endEpochNanos: epochNanos(p.end), attributes: attributes(of: p.attributes),
                       value: int(value))
}

private func doublePoint(_ p: SeamPoint) -> DoublePointData? {
  guard case let .first(value) = p.value else { return nil }
  return DoublePointData(startEpochNanos: epochNanos(p.start), endEpochNanos: epochNanos(p.end), attributes: attributes(of: p.attributes),
                         value: value)
}

private func histogramPoint(_ p: SeamPoint) -> HistogramPointData? {
  guard case let .second(h) = p.value else { return nil }
  return HistogramPointData(startEpochNanos: epochNanos(p.start), endEpochNanos: epochNanos(p.end), attributes: attributes(of: p.attributes),
                            sum: h.sum ?? 0, count: UInt64(exactly: h.count) ?? 0, min: h.min ?? 0, max: h.max ?? 0,
                            boundaries: h.boundaries, counts: h.counts.map(int),
                            hasMin: h.min != nil, hasMax: h.max != nil, hasSum: h.sum != nil)
}

private func epochNanos(_ t: [Double]) -> UInt64 { date(t).timeIntervalSince1970.toNanoseconds }
