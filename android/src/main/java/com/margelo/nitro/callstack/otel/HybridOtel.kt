package com.margelo.nitro.callstack.otel

import androidx.annotation.Keep
import com.callstack.otel.RNOtel
import com.callstack.otel.core.CoreConfig
import com.callstack.otel.core.GlobalAttributes
import com.callstack.otel.core.OtelCore
import com.callstack.otel.core.SignalExport
import com.callstack.otel.core.attributesOf
import com.callstack.otel.core.seamAttributesOf
import com.callstack.otel.instrumentation.AnrInstrumentation
import com.callstack.otel.instrumentation.AppStartInstrumentation
import com.callstack.otel.instrumentation.CrashInstrumentation
import com.callstack.otel.instrumentation.LifecycleInstrumentation
import com.callstack.otel.instrumentation.SessionInstrumentation
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.NitroModules
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.time.Duration.Companion.milliseconds

@DoNotStrip
@Keep
class HybridOtel : HybridOtelSpec() {
  override fun initialize(config: SeamConfig?): SeamInitResult {
    CrashInstrumentation.jsReportedFatalError = false
    val r = RNOtel.initialize(checkNotNull(NitroModules.applicationContext), config?.let {
      val defaults = CoreConfig(it.serviceName)
      CoreConfig(
        serviceName = it.serviceName,
        serviceVersion = it.serviceVersion,
        resourceAttributes = attributesOf(it.resourceAttributes),
        traces = it.traces?.let(::signalExport),
        logs = it.logs?.let(::signalExport),
        metrics = it.metrics?.let(::signalExport),
        deltaMetrics = it.deltaMetrics ?: defaults.deltaMetrics,
        backgroundInactivityTimeout = it.backgroundInactivityTimeout?.milliseconds,
        maxLifetime = it.maxLifetime?.milliseconds,
        sampleRatio = it.sampleRatio ?: defaults.sampleRatio,
        traceRatio = it.traceRatio ?: defaults.traceRatio,
        ignoreUrls = it.ignoreUrls?.toList() ?: defaults.ignoreUrls,
        propagateTraceHeaderCorsUrls = it.propagateTraceHeaderCorsUrls?.toList() ?: defaults.propagateTraceHeaderCorsUrls,
        diskBuffering = it.diskBuffering ?: defaults.diskBuffering,
      )
    }, listOf(LifecycleInstrumentation(), CrashInstrumentation(), AnrInstrumentation(), SessionInstrumentation())
      .filter { config != null && it.name in config.instrumentations })
    val active = OtelCore.instance?.config ?: CoreConfig(serviceName = "")
    return SeamInitResult(
      r.alreadyInitialized,
      r.testMode,
      active.traceRatio,
      active.ignoreUrls.toTypedArray(),
      active.propagateTraceHeaderCorsUrls.toTypedArray(),
      active.logs != null,
      active.metrics != null,
      active.deltaMetrics,
      r.error,
    )
  }

  private fun signalExport(s: SeamSignal) = SignalExport(
    s.url,
    s.headers.mapNotNull { h -> h.value.asFifthOrNull()?.let { v -> h.key to v } }.toMap(),
    s.timeoutMillis?.milliseconds,
    s.compression,
  )

  override fun handOff(spans: Array<SeamSpan>) {
    OtelCore.instance?.handOff(spans)
  }

  override fun handOffLogs(logs: Array<SeamLog>) {
    OtelCore.instance?.handOffLogs(logs)
  }

  override fun handOffMetrics(metrics: Array<SeamScopeMetrics>) {
    OtelCore.instance?.handOffMetrics(metrics)
  }

  override fun flushSync(timeoutMs: Double) {
    CrashInstrumentation.jsReportedFatalError = true
    OtelCore.instance?.flush(timeoutMs.toLong())
  }

  override fun flush(timeoutMs: Double): Promise<Unit> = Promise.async(io) {
    OtelCore.instance?.flush(timeoutMs.toLong())
    Unit
  }

  override fun setGlobalAttributes(set: Array<SeamAttribute>, remove: Array<String>): Array<SeamAttribute> =
    seamAttributesOf(GlobalAttributes.update(attributesOf(set), remove.toList()))

  override fun getAppStart(): SeamAppStart? {
    val core = OtelCore.instance ?: return null
    if (core.startedInBackground || core.sessions.leftForeground) return null
    return SeamAppStart(
      AppStartInstrumentation.processStartMillis().toDouble(),
      AppStartInstrumentation.spanContext?.let { SeamSpanContext(it.traceId, it.spanId, it.traceFlags.asByte().toDouble(), null) },
    )
  }

  override fun claimAppReady() = appReady.compareAndSet(false, true)

  override fun shutdown(): Promise<Unit> = Promise.async(io) { OtelCore.shutdown() }

  override fun getSession(): SeamSession? {
    val sessions = OtelCore.instance?.sessions ?: return null
    val s = sessions.current()
    return SeamSession(s.id, s.previousId, s.startTimestamp / 1e6, sessions.maxLifetime.inWholeMilliseconds.toDouble(), s.sampled)
  }

  private val io = CoroutineScope(Dispatchers.IO)

  private companion object {
    val appReady = AtomicBoolean()
  }
}
