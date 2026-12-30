package com.callstack.otel.instrumentation

import android.content.Context
import android.os.Process
import android.os.SystemClock
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import com.callstack.otel.core.CoreRum
import com.callstack.otel.core.SequentialIds
import com.callstack.otel.core.core
import io.opentelemetry.android.OpenTelemetryRum
import io.opentelemetry.android.instrumentation.AndroidInstrumentation
import io.opentelemetry.android.instrumentation.activity.ActivityLifecycleInstrumentation
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.trace.SpanContext
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.api.trace.TraceFlags
import io.opentelemetry.api.trace.TraceState
import io.opentelemetry.api.trace.Tracer
import io.opentelemetry.api.trace.TracerProvider
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.trace.IdGenerator
import io.opentelemetry.sdk.trace.data.LinkData
import io.opentelemetry.sdk.trace.samplers.Sampler
import io.opentelemetry.sdk.trace.samplers.SamplingDecision
import io.opentelemetry.sdk.trace.samplers.SamplingResult
import java.util.concurrent.atomic.AtomicReference
import io.opentelemetry.context.Context as OtelContext

private const val APP_START = "AppStart"
private const val LIFECYCLE_SCOPE = "io.opentelemetry.lifecycle"

private class ReservedIds(private val ids: IdGenerator) : IdGenerator {
  val traceId: String = ids.generateTraceId()
  val spanId: String = ids.generateSpanId()
  private val nextTraceId = AtomicReference<String?>(traceId)
  private val nextSpanId = AtomicReference<String?>(spanId)
  override fun generateTraceId() = nextTraceId.getAndSet(null) ?: ids.generateTraceId()
  override fun generateSpanId() = nextSpanId.getAndSet(null) ?: ids.generateSpanId()
}

private class ReservedDecision(private val sampler: Sampler, private val reservedTraceId: String) : Sampler by sampler {
  val result: SamplingResult by lazy {
    sampler.shouldSample(OtelContext.root(), reservedTraceId, APP_START, SpanKind.INTERNAL, Attributes.empty(), emptyList())
  }

  override fun shouldSample(
    parentContext: OtelContext,
    traceId: String,
    name: String,
    spanKind: SpanKind,
    attributes: Attributes,
    parentLinks: List<LinkData>,
  ) = if (traceId == reservedTraceId && name == APP_START) result
    else sampler.shouldSample(parentContext, traceId, name, spanKind, attributes, parentLinks)
}

class AppStartInstrumentation : AndroidInstrumentation {
  override val name = "app-start"

  override fun install(context: Context, openTelemetryRum: OpenTelemetryRum) {
    val core = openTelemetryRum.core
    val ids = ReservedIds(if (core.testMode) SequentialIds("0d") else IdGenerator.random())
    val sampler = ReservedDecision(core.sampler, ids.traceId)
    val tracerProvider = core.tracerProviderBuilder().setIdGenerator(ids).setSampler(sampler).build()
    val coldStartMissed = core.startedInBackground || ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
    var coldStart = OpenTelemetry.noop()
    if (!coldStartMissed) {
      coldStart = OpenTelemetrySdk.builder().setTracerProvider(tracerProvider).build()
      val flags = if (sampler.result.decision == SamplingDecision.RECORD_AND_SAMPLE) TraceFlags.getSampled() else TraceFlags.getDefault()
      spanContext = SpanContext.create(ids.traceId, ids.spanId, flags, TraceState.getDefault())
    }
    val kept = tracerProvider.get(LIFECYCLE_SCOPE)
    val dropped = TracerProvider.noop().get(LIFECYCLE_SCOPE)
    ActivityLifecycleInstrumentation()
      .apply { setTracerCustomizer { Tracer { name -> (if (name == APP_START) kept else dropped).spanBuilder(name) } } }
      .install(context, CoreRum(core, coldStart))
  }

  companion object {
    @Volatile var spanContext: SpanContext? = null
      private set

    fun processStartMillis() = System.currentTimeMillis() - (SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime())
  }
}
