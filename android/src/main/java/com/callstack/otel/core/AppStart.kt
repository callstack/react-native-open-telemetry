package com.callstack.otel.core

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.content.Context
import android.os.Process
import android.os.SystemClock
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import io.opentelemetry.android.OpenTelemetryRum
import io.opentelemetry.android.instrumentation.activity.ActivityLifecycleInstrumentation
import io.opentelemetry.android.session.SessionProvider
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
import io.opentelemetry.sdk.trace.SdkTracerProviderBuilder
import io.opentelemetry.sdk.trace.samplers.Sampler
import io.opentelemetry.sdk.trace.samplers.SamplingDecision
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

internal class Rum(override val openTelemetry: OpenTelemetry, override val sessionProvider: SessionProvider) : OpenTelemetryRum {
  override val clock = DeviceClock
  override fun emitEvent(eventName: String, body: String, attributes: Attributes) {}
  override fun shutdown() {}
}

class AppStart(provider: SdkTracerProviderBuilder, ids: IdGenerator, private val sampler: Sampler, private val sessions: SessionManager) {
  private val ids = ReservedIds(ids)
  private val tracerProvider = provider.setIdGenerator(this.ids).build()

  @Volatile var spanContext: SpanContext? = null
    private set

  fun install(context: Context) {
    val coldStartMissed = startedInBackground || ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
    var coldStart = OpenTelemetry.noop()
    if (!coldStartMissed) {
      coldStart = OpenTelemetrySdk.builder().setTracerProvider(tracerProvider).build()
      val decision = sampler.shouldSample(OtelContext.root(), ids.traceId, APP_START, SpanKind.INTERNAL, Attributes.empty(), emptyList()).decision
      val flags = if (decision == SamplingDecision.RECORD_AND_SAMPLE) TraceFlags.getSampled() else TraceFlags.getDefault()
      spanContext = SpanContext.create(ids.traceId, ids.spanId, flags, TraceState.getDefault())
    }
    val kept = tracerProvider.get(LIFECYCLE_SCOPE)
    val dropped = TracerProvider.noop().get(LIFECYCLE_SCOPE)
    ActivityLifecycleInstrumentation()
      .apply { setTracerCustomizer { Tracer { name -> (if (name == APP_START) kept else dropped).spanBuilder(name) } } }
      .install(context, Rum(coldStart, sessions))
  }

  companion object {
    val startedInBackground =
      RunningAppProcessInfo().also(ActivityManager::getMyMemoryState).importance != RunningAppProcessInfo.IMPORTANCE_FOREGROUND

    fun processStartMillis() = System.currentTimeMillis() - (SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime())
  }
}
