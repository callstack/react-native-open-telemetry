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
import com.callstack.otel.core.CoreRum
import com.callstack.otel.core.GlobalAttributes
import com.callstack.otel.core.InitResult
import com.callstack.otel.core.OtelCore
import com.callstack.otel.core.deleteFoldersInBackground
import com.callstack.otel.instrumentation.AnrInstrumentation
import com.callstack.otel.instrumentation.CrashInstrumentation
import com.callstack.otel.instrumentation.NetworkTracing
import com.margelo.nitro.callstack.otel.BuildConfig
import io.opentelemetry.android.instrumentation.AndroidInstrumentation
import io.opentelemetry.android.session.SessionProvider
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.logs.Logger
import io.opentelemetry.api.metrics.Meter
import io.opentelemetry.api.trace.Span
import io.opentelemetry.api.trace.Tracer
import io.opentelemetry.context.Context as OtelContext
import okhttp3.Call
import okhttp3.OkHttpClient
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

object RNOtel {
  private const val TAG = "RNOtel"
  private val observing = AtomicBoolean()
  @Volatile private var network: NetworkTracing? = null
  private val openTelemetry get() = OtelCore.instance?.openTelemetry ?: OpenTelemetry.noop()

  @JvmStatic
  fun start(context: Context, block: RNOtelConfig.() -> Unit) {
    try {
      val app = context.applicationContext
      if (processName() != app.packageName) return
      val r = RNOtelConfig().apply(block).let { initialize(app, it.toCore(), it.instrumentations) }
      if (r.error != null && !r.alreadyInitialized) Log.e(TAG, "init failed; telemetry is off: ${r.error}")
    } catch (e: Exception) {
      Log.e(TAG, "init failed; telemetry is off", e)
    }
  }

  internal fun initialize(context: Context, config: CoreConfig?, instrumentations: List<AndroidInstrumentation>): InitResult {
    val r = OtelCore.initialize(config, context.cacheDir, BuildConfig.OTEL_TEST_MODE, BuildConfig.OTEL_DISTRO_VERSION)
    val core = OtelCore.instance
    if (core != null && observing.compareAndSet(false, true)) {
      Handler(Looper.getMainLooper()).post {
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
          override fun onStart(owner: LifecycleOwner) {
            OtelCore.instance?.sessions?.onForeground()
          }

          override fun onStop(owner: LifecycleOwner) {
            OtelCore.instance?.sessions?.onBackground()
            OtelCore.instance?.forceFlush()
          }
        })
      }
      val reportsCrashes = instrumentations.any { it is CrashInstrumentation }
      val reportsFreezes = instrumentations.any { it is AnrInstrumentation }
      deleteFoldersInBackground(context.cacheDir, buildList {
        if (!reportsCrashes) add("instrumentation/crashes")
        if (!reportsCrashes && !reportsFreezes) add("instrumentation/launches")
      })
      val rum = CoreRum(core, core.openTelemetry)
      for (instrumentation in instrumentations) {
        try {
          instrumentation.install(context, rum)
        } catch (e: Exception) {
          Log.e(TAG, "failed to install instrumentation ${instrumentation.name}", e)
        }
      }
    }
    return r
  }

  @JvmStatic
  @JvmOverloads
  fun tracer(name: String, version: String? = null): Tracer {
    return openTelemetry.tracerProvider.tracerBuilder(name).apply { version?.let(::setInstrumentationVersion) }.build()
  }

  @JvmStatic
  @JvmOverloads
  fun meter(name: String, version: String? = null): Meter {
    return openTelemetry.meterProvider.meterBuilder(name).apply { version?.let(::setInstrumentationVersion) }.build()
  }

  @JvmStatic
  @JvmOverloads
  fun logger(name: String, version: String? = null): Logger {
    return openTelemetry.logsBridge.loggerBuilder(name).apply { version?.let(::setInstrumentationVersion) }.build()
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
    val tracing = OtelCore.instance?.let { core -> network ?: NetworkTracing(core).also { network = it } }
    (tracing?.callFactoryFor(request.url.toString(), client) ?: client).newCall(request)
  }

  @JvmStatic
  fun contextFrom(traceparent: String): OtelContext = com.callstack.otel.core.contextFrom(traceparent)

  @JvmStatic
  fun traceparentOf(span: Span): String = com.callstack.otel.core.traceparentOf(span)

  private fun processName(): String =
    if (Build.VERSION.SDK_INT >= 28) Application.getProcessName()
    else File("/proc/self/cmdline").readText().substringBefore('\u0000').trim()
}
