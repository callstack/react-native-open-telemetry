package com.callstack.otel

import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.callstack.otel.core.CoreConfig
import com.callstack.otel.core.DeviceClock
import com.callstack.otel.core.GlobalAttributes
import com.callstack.otel.core.InitResult
import com.callstack.otel.core.OtelCore
import com.margelo.nitro.callstack.otel.BuildConfig
import io.opentelemetry.android.session.SessionProvider
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.logs.Logger
import io.opentelemetry.api.logs.LogRecordBuilder
import io.opentelemetry.api.metrics.Meter
import io.opentelemetry.api.trace.Span
import io.opentelemetry.api.trace.Tracer
import io.opentelemetry.context.Context as OtelContext
import okhttp3.Call
import okhttp3.OkHttpClient
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

object RNOtel {
  private const val TAG = "RNOtel"
  private val observing = AtomicBoolean()

  @JvmStatic
  fun start(context: Context, block: RNOtelConfig.() -> Unit) {
    try {
      val app = context.applicationContext
      if (processName() != app.packageName) return
      val r = initialize(app, RNOtelConfig().apply(block).toCore())
      if (r.error != null && !r.alreadyInitialized) Log.e(TAG, "init failed; telemetry is off: ${r.error}")
      if (!r.alreadyInitialized) OtelCore.instance?.appStart?.install(app)
    } catch (e: Exception) {
      Log.e(TAG, "init failed; telemetry is off", e)
    }
  }

  internal fun initialize(context: Context, config: CoreConfig?): InitResult {
    val r = OtelCore.initialize(config, context.cacheDir, BuildConfig.OTEL_TEST_MODE, BuildConfig.OTEL_DISTRO_VERSION)
    if (OtelCore.instance != null && observing.compareAndSet(false, true)) {
      OtelCore.instance?.reportCrashes(context)
      Handler(Looper.getMainLooper()).post {
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
          override fun onStart(owner: LifecycleOwner) {
            OtelCore.instance?.sessions?.onForeground()
            OtelCore.instance?.emitAppState("foreground")
          }

          override fun onStop(owner: LifecycleOwner) {
            OtelCore.instance?.sessions?.onBackground()
            OtelCore.instance?.emitAppState("background")
            OtelCore.instance?.forceFlush()
          }
        })
      }
    }
    return r
  }

  @JvmStatic
  @JvmOverloads
  fun tracer(name: String, version: String? = null): Tracer {
    val provider = OtelCore.instance?.tracerProvider ?: OpenTelemetry.noop().tracerProvider
    return provider.tracerBuilder(name).apply { version?.let(::setInstrumentationVersion) }.build()
  }

  @JvmStatic
  @JvmOverloads
  fun meter(name: String, version: String? = null): Meter {
    val provider = OtelCore.instance?.meterProvider ?: OpenTelemetry.noop().meterProvider
    return provider.meterBuilder(name).apply { version?.let(::setInstrumentationVersion) }.build()
  }

  @JvmStatic
  @JvmOverloads
  fun logger(name: String, version: String? = null): Logger {
    val provider = OtelCore.instance?.loggerProvider
    val logger = provider?.loggerBuilder(name)?.apply { version?.let(::setInstrumentationVersion) }?.build()
    return if (logger == null) OpenTelemetry.noop().logsBridge.get(name) else Dated(logger)
  }

  @JvmField
  val sessionProvider = SessionProvider { OtelCore.instance?.sessions?.getSessionId().orEmpty() }

  @JvmStatic
  fun setGlobalAttributes(attributes: Attributes) {
    GlobalAttributes.update(attributes, emptyList())
  }

  @JvmStatic
  fun removeGlobalAttributes(vararg keys: String) {
    GlobalAttributes.update(Attributes.empty(), keys.toList())
  }

  @JvmStatic
  fun callFactory(client: OkHttpClient): Call.Factory = Call.Factory { request ->
    (OtelCore.instance?.network?.callFactoryFor(request.url.toString(), client) ?: client).newCall(request)
  }

  @JvmStatic
  fun contextFrom(traceparent: String): OtelContext = com.callstack.otel.core.contextFrom(traceparent)

  @JvmStatic
  fun traceparentOf(span: Span): String = com.callstack.otel.core.traceparentOf(span)

  private fun processName(): String =
    if (Build.VERSION.SDK_INT >= 28) Application.getProcessName()
    else File("/proc/self/cmdline").readText().substringBefore('\u0000').trim()

  private class Dated(private val logger: Logger) : Logger {
    override fun logRecordBuilder(): LogRecordBuilder = logger.logRecordBuilder().apply {
      val now = DeviceClock.now()
      setTimestamp(now, TimeUnit.NANOSECONDS)
      setObservedTimestamp(now, TimeUnit.NANOSECONDS)
    }
  }
}
