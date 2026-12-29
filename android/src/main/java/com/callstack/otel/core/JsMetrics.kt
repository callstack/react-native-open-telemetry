package com.callstack.otel.core

import android.util.Log
import com.margelo.nitro.callstack.otel.SeamHistogram
import com.margelo.nitro.callstack.otel.SeamMetric
import com.margelo.nitro.callstack.otel.SeamMetricKind
import com.margelo.nitro.callstack.otel.SeamPoint
import com.margelo.nitro.callstack.otel.SeamScopeMetrics
import io.opentelemetry.sdk.common.InstrumentationScopeInfo
import io.opentelemetry.sdk.metrics.data.AggregationTemporality
import io.opentelemetry.sdk.metrics.data.DoublePointData
import io.opentelemetry.sdk.metrics.data.GaugeData
import io.opentelemetry.sdk.metrics.data.HistogramData
import io.opentelemetry.sdk.metrics.data.HistogramPointData
import io.opentelemetry.sdk.metrics.data.LongPointData
import io.opentelemetry.sdk.metrics.data.MetricData
import io.opentelemetry.sdk.metrics.data.SumData
import io.opentelemetry.sdk.metrics.export.MetricProducer
import io.opentelemetry.sdk.metrics.internal.data.ImmutableMetricData
import io.opentelemetry.sdk.resources.Resource
import java.util.concurrent.ConcurrentLinkedQueue

internal class JsMetrics : MetricProducer {
  private val handedOff = ConcurrentLinkedQueue<SeamScopeMetrics>()

  fun add(metrics: Array<SeamScopeMetrics>) {
    handedOff.addAll(metrics)
  }

  override fun produce(resource: Resource): Collection<MetricData> =
    generateSequence(handedOff::poll).toList().flatMap { (seamScope, metrics) ->
      val scope = scopeInfoOf(seamScope)
      metrics.mapNotNull { metric ->
        runCatching { metricData(metric, scope, resource) }.onFailure { Log.w("RNOtel", "dropped metric ${metric.name}", it) }.getOrNull()
      }
    }
}

private fun metricData(m: SeamMetric, scope: InstrumentationScopeInfo, resource: Resource): MetricData = with(m) {
  val temporality = if (isDelta) AggregationTemporality.DELTA else AggregationTemporality.CUMULATIVE
  when (kind) {
    SeamMetricKind.HISTOGRAM -> ImmutableMetricData.createDoubleHistogram(
      resource, scope, name, description, unit, HistogramData.create(temporality, points.mapNotNull(::histogramPoint)))
    SeamMetricKind.SUM ->
      if (isLong) ImmutableMetricData.createLongSum(
        resource, scope, name, description, unit, SumData.createLongSumData(isMonotonic, temporality, points.mapNotNull(::longPoint)))
      else ImmutableMetricData.createDoubleSum(
        resource, scope, name, description, unit, SumData.createDoubleSumData(isMonotonic, temporality, points.mapNotNull(::doublePoint)))
    SeamMetricKind.GAUGE ->
      if (isLong) ImmutableMetricData.createLongGauge(
        resource, scope, name, description, unit, GaugeData.createLongGaugeData(points.mapNotNull(::longPoint)))
      else ImmutableMetricData.createDoubleGauge(
        resource, scope, name, description, unit, GaugeData.createDoubleGaugeData(points.mapNotNull(::doublePoint)))
  }
}

private fun longPoint(p: SeamPoint) = p.value.asFirstOrNull()?.let {
  LongPointData.create(epochNanos(p.start), epochNanos(p.end), attributesOf(p.attributes), it.toLong())
}

private fun doublePoint(p: SeamPoint) = p.value.asFirstOrNull()?.let {
  DoublePointData.create(epochNanos(p.start), epochNanos(p.end), attributesOf(p.attributes), it, emptyList())
}

private fun histogramPoint(p: SeamPoint) = p.value.asSecondOrNull()?.let { h: SeamHistogram ->
  HistogramPointData.create(
    epochNanos(p.start), epochNanos(p.end), attributesOf(p.attributes), h.sum ?: 0.0,
    h.min != null, h.min ?: 0.0, h.max != null, h.max ?: 0.0,
    h.boundaries.toList(), h.counts.map { it.toLong() },
  )
}
