package com.callstack.otel.core

import android.content.Context as AndroidContext
import android.os.Build
import android.os.SystemClock
import com.margelo.nitro.callstack.otel.SeamLog
import com.margelo.nitro.callstack.otel.SeamScopeMetrics
import com.margelo.nitro.callstack.otel.SeamSpan
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.logs.Severity
import io.opentelemetry.api.trace.Span
import io.opentelemetry.context.Context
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
import io.opentelemetry.sdk.metrics.internal.MeterConfig
import io.opentelemetry.sdk.metrics.internal.SdkMeterProviderUtil
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.export.SpanExporter
import io.opentelemetry.sdk.resources.Resource
import io.opentelemetry.sdk.trace.IdGenerator
import io.opentelemetry.sdk.trace.ReadWriteSpan
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.SpanProcessor
import io.opentelemetry.sdk.trace.export.BatchSpanProcessor
import io.opentelemetry.sdk.trace.samplers.Sampler
import java.io.File
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

private class SequentialIds(private val prefix: String) : IdGenerator {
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
  private var started = false
  private val d by lazy {
    build().also { started = true }
  }

  override fun export(spans: Collection<SpanData>) = d.export(spans)
  override fun flush(): CompletableResultCode = d.flush()
  override fun shutdown(): CompletableResultCode = if (started) d.shutdown() else CompletableResultCode.ofSuccess()
}

private class LazyLogExporter(private val build: () -> LogRecordExporter) : LogRecordExporter {
  private var started = false
  private val d by lazy {
    build().also { started = true }
  }

  override fun export(logs: Collection<LogRecordData>) = d.export(logs)
  override fun flush(): CompletableResultCode = d.flush()
  override fun shutdown(): CompletableResultCode = if (started) d.shutdown() else CompletableResultCode.ofSuccess()
}

private class LazyMetricExporter(private val build: () -> MetricExporter) :
  MetricExporter, AggregationTemporalitySelector by AggregationTemporalitySelector.alwaysCumulative() {
  private var started = false
  private val d by lazy {
    build().also { started = true }
  }

  override fun export(metrics: Collection<MetricData>) = d.export(metrics)
  override fun flush(): CompletableResultCode = d.flush()
  override fun shutdown(): CompletableResultCode = if (started) d.shutdown() else CompletableResultCode.ofSuccess()
}

private const val TEST_SCHEDULE_DELAY_SECONDS = 120L

private val platformAttributes = Attributes.builder()
  .put("os.type", "linux")
  .put("os.name", "Android")
  .put("os.version", Build.VERSION.RELEASE)
  .put("android.os.api_level", Build.VERSION.SDK_INT.toString())
  .put("device.manufacturer", Build.MANUFACTURER)
  .put("device.model.identifier", Build.MODEL)
  .build()

private class Pipeline(config: CoreConfig, bufferDir: File, resource: Resource, testMode: Boolean) {
  private val spanExporter = config.traces?.let { traces ->
    val http = LazyExporter {
      OtlpHttpSpanExporter.builder().setEndpoint(traces.url).setHeaders { traces.headers }.build()
    }
    if (config.diskBuffering) BufferedSpanExporter(bufferDir, http) else http
  }

  private val logExporter = config.logs?.let { logs ->
    val http = LazyLogExporter {
      OtlpHttpLogRecordExporter.builder().setEndpoint(logs.url).setHeaders { logs.headers }.build()
    }
    if (config.diskBuffering) BufferedLogExporter(bufferDir, http) else http
  }

  val metricExporter = config.metrics?.let { metrics ->
    val http = LazyMetricExporter {
      OtlpHttpMetricExporter.builder().setEndpoint(metrics.url).setHeaders { metrics.headers }.build()
    }
    if (config.diskBuffering) BufferedMetricExporter(bufferDir, http) else http
  }

  val spans = spanExporter?.let {
    BatchSpanProcessor.builder(it)
      .apply { if (testMode) setScheduleDelay(TEST_SCHEDULE_DELAY_SECONDS, TimeUnit.SECONDS) }.build()
  }

  val loggerProvider: SdkLoggerProvider? = logExporter?.let {
    SdkLoggerProvider.builder().setResource(resource).addLogRecordProcessor(
      BatchLogRecordProcessor.builder(it)
        .apply { if (testMode) setScheduleDelay(TEST_SCHEDULE_DELAY_SECONDS, TimeUnit.SECONDS) }.build(),
    ).build()
  }

  val crashes: SdkLoggerProvider? = (logExporter as? BufferedLogExporter)?.let {
    SdkLoggerProvider.builder().setResource(resource).addLogRecordProcessor(crashesForNextLaunch(bufferDir, it)).build()
  }

  fun flushExporters() = CompletableResultCode.ofAll(listOfNotNull(spanExporter?.flush(), logExporter?.flush()))

  fun discard() {
    spanExporter?.shutdown()
    logExporter?.shutdown()
    metricExporter?.shutdown()
    spans?.shutdown()
    loggerProvider?.shutdown()
    crashes?.shutdown()
  }
}

private class PipelineSpanProcessor(private val pipeline: () -> Pipeline?) : SpanProcessor {
  override fun onStart(parentContext: Context, span: ReadWriteSpan) {}
  override fun isStartRequired() = false
  override fun onEnd(span: ReadableSpan) { pipeline()?.spans?.onEnd(span) }
  override fun isEndRequired() = true
  override fun forceFlush(): CompletableResultCode = pipeline()?.spans?.forceFlush() ?: CompletableResultCode.ofSuccess()
}

private class PipelineMetricExporter(private val pipeline: () -> Pipeline?) :
  MetricExporter, AggregationTemporalitySelector by AggregationTemporalitySelector.alwaysCumulative() {
  override fun export(metrics: Collection<MetricData>) = pipeline()?.metricExporter?.export(metrics) ?: CompletableResultCode.ofSuccess()
  override fun flush(): CompletableResultCode = pipeline()?.metricExporter?.flush() ?: CompletableResultCode.ofSuccess()
  override fun shutdown(): CompletableResultCode = CompletableResultCode.ofSuccess()
}

class OtelCore(private val config: CoreConfig, private val cacheDir: File, testMode: Boolean = false, distroVersion: String = "unknown") {
  val resource: Resource = Resource.getDefault().merge(
    Resource.create(
      platformAttributes.toBuilder()
        .putAll(config.resourceAttributes)
        .put("service.name", config.serviceName)
        .apply { config.serviceVersion?.let { put("service.version", it) } }
        .put("telemetry.distro.name", DISTRO_NAME)
        .put("telemetry.distro.version", distroVersion)
        .build(),
    ),
  )

  private val openPipeline = { Pipeline(config, File(cacheDir, "opentelemetry"), resource, testMode) }
  @Volatile private var pipeline: Pipeline? = null

  private val jsMetrics = JsMetrics()

  val meterProvider: SdkMeterProvider? = config.metrics?.let {
    SdkMeterProvider.builder().setResource(resource).setExemplarFilter(ExemplarFilter.alwaysOff())
      .registerMetricProducer(jsMetrics)
      .registerMetricReader(
        PeriodicMetricReader.builder(PipelineMetricExporter { pipeline }).setInternalTelemetryVersion(InternalTelemetryVersion.LEGACY)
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

  private val sampler = SessionSampler(sessions, Sampler.traceIdRatioBased(config.traceRatio))

  private fun tracerProviderBuilder() = SdkTracerProvider.builder()
    .setResource(resource)
    .setSampler(sampler)
    .addSpanProcessor(GlobalAttributes)
    .addSpanProcessor(sessions)
    .addSpanProcessor(PipelineSpanProcessor { pipeline })

  val tracerProvider: SdkTracerProvider = tracerProviderBuilder()
    .apply { if (testMode) setIdGenerator(SequentialIds("0b")) }
    .build()

  val appStart = AppStart(tracerProviderBuilder(), if (testMode) SequentialIds("0d") else IdGenerator.random(), sampler, sessions)

  val network by lazy { NetworkTracing(tracerProvider, config.ignoreUrls, config.propagateTraceHeaderCorsUrls) }

  val enabled get() = pipeline != null

  init {
    setEnabled(config.enabled)
  }

  @Synchronized fun setEnabled(enabled: Boolean) {
    if (enabled && this.enabled) return
    val old = pipeline
    pipeline = if (enabled) openPipeline() else null
    old?.discard()
    if (!enabled) deleteBuffers(cacheDir)
    sessions.setEnabled(enabled)
    meterProvider?.let { provider ->
      SdkMeterProviderUtil.setMeterConfigurator(provider) { if (enabled) MeterConfig.defaultConfig() else MeterConfig.disabled() }
    }
  }

  fun handOff(spans: Array<SeamSpan>) {
    pipeline?.spans?.let { for (s in spans) it.onEnd(JsSpanData(s, resource)) }
  }

  fun handOffLogs(logs: Array<SeamLog>) {
    val provider = pipeline?.loggerProvider ?: return
    for (log in logs) {
      val scope = log.scope
      provider.loggerBuilder(scope.name)
        .apply { scope.version?.let(::setInstrumentationVersion) }
        .apply { scope.schemaUrl?.let(::setSchemaUrl) }
        .build().logRecordBuilder()
        .setContext(log.context?.let { Context.root().with(Span.wrap(contextOf(it))) } ?: Context.root())
        .setTimestamp(epochNanos(log.time), TimeUnit.NANOSECONDS)
        .setObservedTimestamp(epochNanos(log.observedTime), TimeUnit.NANOSECONDS)
        .setSeverity(severityOf(log.severity.toInt()))
        .apply { log.eventName?.let(::setEventName) }
        .setAllAttributes(attributesOf(log.attributes))
        .emit()
    }
  }

  fun handOffMetrics(metrics: Array<SeamScopeMetrics>) {
    val provider = meterProvider?.takeIf { enabled } ?: return
    jsMetrics.add(metrics)
    provider.forceFlush()
  }

  fun reportCrashes(context: AndroidContext) {
    if (config.logs != null && config.diskBuffering) CrashReporting.install(context, { pipeline?.crashes }, sessions)
  }

  fun emitAppState(state: String) {
    val logger = pipeline?.loggerProvider?.get("$DISTRO_NAME/lifecycle") ?: return
    val session = sessions.current() ?: return
    logger.logRecordBuilder()
      .setContext(Context.root())
      .setTimestamp(DeviceClock.now(), TimeUnit.NANOSECONDS)
      .setEventName("device.app.lifecycle")
      .setAllAttributes(GlobalAttributes.current)
      .setAllAttributes(session.attributes)
      .setAttribute("android.app.state", state)
      .emit()
  }

  private fun severityOf(number: Int) =
    Severity.entries.firstOrNull { it.severityNumber == number } ?: Severity.UNDEFINED_SEVERITY_NUMBER

  fun forceFlush(): CompletableResultCode =
    CompletableResultCode.ofAll(listOfNotNull(tracerProvider.forceFlush(), pipeline?.loggerProvider?.forceFlush(), meterProvider?.forceFlush()))

  fun flush(timeoutMs: Long) {
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
    forceFlush().join(timeoutMs, TimeUnit.MILLISECONDS)
    pipeline?.flushExporters()?.join(deadline - System.nanoTime(), TimeUnit.NANOSECONDS)
  }

  companion object {
    private var state: InitResult? = null
    @Volatile var instance: OtelCore? = null
      private set

    @Synchronized fun initialize(
      config: CoreConfig?,
      cacheDir: File,
      testMode: Boolean = false,
      distroVersion: String = "unknown",
    ): InitResult {
      state?.let { return it.copy(alreadyInitialized = true) }
      if (config == null) return InitResult(false, testMode, "not initialized: no config")
      val err = validateExport(config) ?: validateTraceRatio(config.traceRatio)
      if (!config.enabled || !config.diskBuffering) deleteBuffers(cacheDir)
      else if (err == null) deleteSignalBuffers(cacheDir, config)
      val result = InitResult(
        false, testMode, err, config.traceRatio, config.ignoreUrls, config.propagateTraceHeaderCorsUrls,
        config.logs != null, config.metrics != null,
      )
      if (err == null) {
        try { instance = OtelCore(config, cacheDir, testMode, distroVersion) } catch (e: Exception) {
          return InitResult(false, testMode, "init failed: ${e.message}").also { state = it }
        }
      }
      state = result
      return result
    }

    @Synchronized internal fun resetForTest() { state = null; instance = null }
  }
}
