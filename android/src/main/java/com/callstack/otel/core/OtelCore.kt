package com.callstack.otel.core

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.content.Context
import android.os.Build
import android.os.SystemClock
import com.margelo.nitro.callstack.otel.SeamLog
import com.margelo.nitro.callstack.otel.SeamScopeMetrics
import com.margelo.nitro.callstack.otel.SeamSpan
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.baggage.propagation.W3CBaggagePropagator
import io.opentelemetry.api.common.AttributeKey.stringKey
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.logs.LoggerProvider
import io.opentelemetry.api.metrics.MeterProvider
import io.opentelemetry.api.trace.propagation.W3CTraceContextPropagator
import io.opentelemetry.context.Context as OtelContext
import io.opentelemetry.context.propagation.ContextPropagators
import io.opentelemetry.context.propagation.TextMapPropagator
import io.opentelemetry.exporter.otlp.http.logs.OtlpHttpLogRecordExporter
import io.opentelemetry.exporter.otlp.http.metrics.OtlpHttpMetricExporter
import io.opentelemetry.exporter.otlp.http.trace.OtlpHttpSpanExporter
import io.opentelemetry.sdk.common.Clock
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.common.InternalTelemetryVersion
import io.opentelemetry.sdk.logs.SdkLoggerProvider
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.BatchLogRecordProcessor
import io.opentelemetry.sdk.logs.export.LogRecordExporter
import io.opentelemetry.sdk.metrics.ExemplarFilter
import io.opentelemetry.sdk.metrics.SdkMeterProvider
import io.opentelemetry.sdk.metrics.data.MetricData
import io.opentelemetry.sdk.metrics.export.AggregationTemporalitySelector
import io.opentelemetry.sdk.metrics.export.MetricExporter
import io.opentelemetry.sdk.metrics.export.PeriodicMetricReader
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.export.SpanExporter
import io.opentelemetry.sdk.resources.Resource
import io.opentelemetry.sdk.trace.IdGenerator
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.BatchSpanProcessor
import io.opentelemetry.sdk.trace.samplers.Sampler
import java.io.File
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

internal class SequentialIds(private val prefix: String) : IdGenerator {
  private val t = AtomicLong()
  private val s = AtomicLong()
  override fun generateTraceId() = prefix + t.incrementAndGet().toString().padStart(30, '0')
  override fun generateSpanId() = prefix + s.incrementAndGet().toString().padStart(14, '0')
}

internal object DeviceClock : Clock {
  override fun now() = Clock.getDefault().now()
  override fun nanoTime() = SystemClock.elapsedRealtimeNanos()
}

const val DISTRO_NAME = "react-native-open-telemetry"

private class LazyExporter(private val build: () -> SpanExporter) : SpanExporter {
  private val d by lazy(build)
  override fun export(spans: Collection<SpanData>) = d.export(spans)
  override fun flush(): CompletableResultCode = d.flush()
  override fun shutdown(): CompletableResultCode = d.shutdown()
}

private class LazyLogExporter(private val build: () -> LogRecordExporter) : LogRecordExporter {
  private val d by lazy(build)
  override fun export(logs: Collection<LogRecordData>) = d.export(logs)
  override fun flush(): CompletableResultCode = d.flush()
  override fun shutdown(): CompletableResultCode = d.shutdown()
}

private class LazyMetricExporter(temporality: AggregationTemporalitySelector, private val build: () -> MetricExporter) :
  MetricExporter, AggregationTemporalitySelector by temporality {
  private val d by lazy(build)
  override fun export(metrics: Collection<MetricData>) = d.export(metrics)
  override fun flush(): CompletableResultCode = d.flush()
  override fun shutdown(): CompletableResultCode = d.shutdown()
}

private val SESSION_ID = stringKey("session.id")
private const val SHUTDOWN_TIMEOUT_MS = 10_000L
private const val TEST_SCHEDULE_DELAY_SECONDS = 120L

private fun detectedAttributes(context: Context) = Attributes.builder()
  .put("service.name", context.packageName)
  .apply { context.packageManager.getPackageInfo(context.packageName, 0).versionName?.let { put("service.version", it) } }
  .put("os.type", "linux")
  .put("os.name", "Android")
  .put("os.version", Build.VERSION.RELEASE)
  .put("android.os.api_level", Build.VERSION.SDK_INT.toString())
  .put("device.manufacturer", Build.MANUFACTURER)
  .put("device.model.identifier", Build.MODEL)

class OtelCore(val config: CoreConfig, context: Context, internal val testMode: Boolean = false, distroVersion: String = "unknown") {
  private val cacheDir = context.cacheDir
  val resource: Resource = Resource.getDefault().merge(
    Resource.create(
      detectedAttributes(context)
        .putAll(config.resourceAttributes)
        .apply { if (config.serviceName.isNotEmpty()) put("service.name", config.serviceName) }
        .apply { if (!config.serviceVersion.isNullOrEmpty()) put("service.version", config.serviceVersion) }
        .put("telemetry.distro.name", DISTRO_NAME)
        .put("telemetry.distro.version", distroVersion)
        .build(),
    ),
  )

  private val bufferDir = File(cacheDir, "opentelemetry")
  val instrumentationDir = File(bufferDir, "instrumentation")

  private val spanExporter = config.traces?.let { traces ->
    val http = LazyExporter {
      OtlpHttpSpanExporter.builder().setEndpoint(traces.url).setHeaders { traces.headers }
        .setTimeout(traces.timeout.inWholeMilliseconds, TimeUnit.MILLISECONDS).setCompression(traces.compression).build()
    }
    if (config.diskBuffering) BufferedSpanExporter(bufferDir, http) else http
  }

  private val logExporter = config.logs?.let { logs ->
    val http = LazyLogExporter {
      OtlpHttpLogRecordExporter.builder().setEndpoint(logs.url).setHeaders { logs.headers }
        .setTimeout(logs.timeout.inWholeMilliseconds, TimeUnit.MILLISECONDS).setCompression(logs.compression).build()
    }
    if (config.diskBuffering) BufferedLogExporter(bufferDir, http) else http
  }

  private val metricExporter = config.metrics?.let { metrics ->
    val temporality =
      if (config.deltaMetrics) AggregationTemporalitySelector.deltaPreferred()
      else AggregationTemporalitySelector.alwaysCumulative()
    val http = LazyMetricExporter(temporality) {
      OtlpHttpMetricExporter.builder().setEndpoint(metrics.url).setHeaders { metrics.headers }
        .setTimeout(metrics.timeout.inWholeMilliseconds, TimeUnit.MILLISECONDS).setCompression(metrics.compression).build()
    }
    if (config.diskBuffering) BufferedMetricExporter(bufferDir, http) else http
  }

  private val bsp = spanExporter?.let {
    BatchSpanProcessor.builder(it)
      .apply { if (testMode) setScheduleDelay(TEST_SCHEDULE_DELAY_SECONDS, TimeUnit.SECONDS) }.build()
  }

  private val logProcessor = logExporter?.let {
    BatchLogRecordProcessor.builder(it)
      .apply { if (testMode) setScheduleDelay(TEST_SCHEDULE_DELAY_SECONDS, TimeUnit.SECONDS) }.build()
  }
  private val immediateLogProcessor =
    logProcessor?.let { ImmediateLogRecordProcessor(it, config.logRecordLimits, config.logRecordProcessors) }

  private val jsMetrics = JsMetrics()

  val meterProvider: SdkMeterProvider? = metricExporter?.let {
    SdkMeterProvider.builder().setResource(resource).setExemplarFilter(ExemplarFilter.alwaysOff())
      .apply { config.views.forEach { (selector, view) -> registerView(selector, view) } }
      .registerMetricProducer(jsMetrics)
      .registerMetricReader(
        PeriodicMetricReader.builder(it).setInternalTelemetryVersion(InternalTelemetryVersion.LEGACY)
          .apply { if (testMode) setInterval(TEST_SCHEDULE_DELAY_SECONDS, TimeUnit.SECONDS) }.build(),
      ).build()
  }

  val sessions = SessionManager(
    clock = DeviceClock,
    backgroundInactivityTimeout = if (testMode) 2.seconds else config.backgroundInactivityTimeout ?: 15.minutes,
    maxLifetime = if (testMode) 30.seconds else config.maxLifetime ?: 4.hours,
    sampleRatio = config.sampleRatio,
    newId = if (testMode) SequentialIds("0c")::generateTraceId else ({ UUID.randomUUID().toString().uppercase() }),
  )

  val loggerProvider: SdkLoggerProvider? = immediateLogProcessor?.let {
    SdkLoggerProvider.builder().setResource(resource).setLogLimits { config.logRecordLimits }
      .addLogRecordProcessor { _, record ->
        val stamps = GlobalAttributes.current.toBuilder()
        if (record.getAttribute(SESSION_ID) == null) stamps.putAll(sessions.current().attributes)
        record.setAllAttributes(stamps.putAll(record.attributes).build())
      }
      .apply { it.processors.forEach(::addLogRecordProcessor) }.build()
  }

  val sampler: Sampler = Sampler.parentBasedBuilder(SessionSampler(sessions, Sampler.traceIdRatioBased(config.traceRatio), config.sampler))
    .setLocalParentSampled(config.sampler)
    .setRemoteParentSampled(config.sampler)
    .build()

  fun tracerProviderBuilder() = SdkTracerProvider.builder()
    .setResource(resource)
    .setSampler(sampler)
    .setSpanLimits(config.spanLimits)
    .addSpanProcessor(GlobalAttributes)
    .addSpanProcessor(sessions)
    .apply { (config.spanProcessors + listOfNotNull(bsp)).forEach(::addSpanProcessor) }

  val tracerProvider: SdkTracerProvider = tracerProviderBuilder()
    .apply { if (testMode) setIdGenerator(SequentialIds("0b")) }
    .build()

  val startedInBackground =
    RunningAppProcessInfo().also(ActivityManager::getMyMemoryState).importance != RunningAppProcessInfo.IMPORTANCE_FOREGROUND

  fun handOff(spans: Array<SeamSpan>) {
    bsp?.let { for (s in spans) it.onEnd(JsSpanData(s, resource)) }
  }

  fun handOffLogs(logs: Array<SeamLog>) {
    logProcessor?.let { for (log in logs) it.onEmit(OtelContext.root(), JsLogRecord(log, resource)) }
  }

  fun handOffMetrics(metrics: Array<SeamScopeMetrics>) {
    val provider = meterProvider ?: return
    jsMetrics.add(metrics)
    provider.forceFlush()
  }

  internal val bufferedLogs = immediateLogProcessor?.takeIf { logExporter is BufferedLogExporter }

  private val propagators = config.propagators
    ?: ContextPropagators.create(TextMapPropagator.composite(W3CTraceContextPropagator.getInstance(), W3CBaggagePropagator.getInstance()))

  val openTelemetry: OpenTelemetry = object : OpenTelemetry by OpenTelemetry.noop() {
    override fun getTracerProvider() = this@OtelCore.tracerProvider
    override fun getLogsBridge() = loggerProvider ?: LoggerProvider.noop()
    override fun getMeterProvider() = this@OtelCore.meterProvider ?: MeterProvider.noop()
    override fun getPropagators() = this@OtelCore.propagators
  }

  fun forceFlush(): CompletableResultCode =
    CompletableResultCode.ofAll(listOfNotNull(tracerProvider.forceFlush(), loggerProvider?.forceFlush(), logProcessor?.forceFlush(), meterProvider?.forceFlush()))

  fun flush(timeoutMs: Long) {
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
    forceFlush().join(timeoutMs, TimeUnit.MILLISECONDS)
    CompletableResultCode.ofAll(listOfNotNull(spanExporter?.flush(), logExporter?.flush()))
      .join(deadline - System.nanoTime(), TimeUnit.NANOSECONDS)
  }

  private fun shutdown() {
    flush(SHUTDOWN_TIMEOUT_MS)
    CompletableResultCode.ofAll(listOfNotNull(tracerProvider.shutdown(), loggerProvider?.shutdown(), logProcessor?.shutdown(), meterProvider?.shutdown()))
      .join(SHUTDOWN_TIMEOUT_MS, TimeUnit.MILLISECONDS)
    deleteBuffers(cacheDir)
  }

  companion object {
    private var state: InitResult? = null
    @Volatile var instance: OtelCore? = null
      private set

    @Synchronized fun initialize(
      config: CoreConfig?,
      context: Context,
      testMode: Boolean = false,
      distroVersion: String = "unknown",
    ): InitResult {
      state?.let { return it.copy(alreadyInitialized = true) }
      if (config == null) return InitResult(false, testMode, "not initialized: no config")
      val cacheDir = context.cacheDir
      val err = validateExport(config) ?: validateTraceRatio(config.traceRatio)
      if (!config.diskBuffering) onCleanupThread { deleteBuffers(cacheDir) }
      else if (err == null) deleteSignalBuffers(cacheDir, config)
      val result = InitResult(
        false, testMode, err, config.traceRatio, config.ignoreUrls, config.propagateTraceHeaderCorsUrls,
        config.logs != null, config.metrics != null, config.deltaMetrics,
      )
      if (err == null) {
        try { instance = OtelCore(config, context, testMode, distroVersion) } catch (e: Exception) {
          return InitResult(false, testMode, "init failed: ${e.message}").also { state = it }
        }
      }
      state = result
      return result
    }

    fun shutdown() {
      val core = synchronized(this) {
        instance.also {
          instance = null
          state = state?.copy(error = "telemetry was shut down")
        }
      }
      core?.shutdown()
    }

    @Synchronized internal fun resetForTest() { state = null; instance = null }
  }
}
