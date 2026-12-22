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
import com.callstack.otel.core.GlobalAttributes
import com.callstack.otel.core.InitResult
import com.callstack.otel.core.OtelCore
import com.margelo.nitro.callstack.otel.BuildConfig
import io.opentelemetry.android.session.SessionProvider
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.trace.Span
import io.opentelemetry.api.trace.Tracer
import io.opentelemetry.context.Context as OtelContext
import okhttp3.Call
import okhttp3.OkHttpClient
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

object RNOtel {
  private const val TAG = "RNOtel"
  private var spikeContext: Context? = null
  private val observing = AtomicBoolean()

  @JvmStatic
  fun start(context: Context, block: RNOtelConfig.() -> Unit) {
    try {
      val app = context.applicationContext
      if (processName() != app.packageName) return
      spikeContext = app
      val r = initialize(RNOtelConfig().apply(block).toCore())
      if (r.error != null && !r.alreadyInitialized) Log.e(TAG, "init failed; telemetry is off: ${r.error}")
    } catch (e: Exception) {
      Log.e(TAG, "init failed; telemetry is off", e)
    }
  }

  internal fun initialize(config: CoreConfig?): InitResult {
    val app = com.margelo.nitro.NitroModules.applicationContext ?: spikeContext
    val spike = { name: String -> File(app!!.getExternalFilesDir(null), "otel-$name").takeIf { it.exists() }?.readText()?.trim() }
    val dir = if (spike("buffer") == "off") null else File(app!!.cacheDir, "opentelemetry")
    val r = OtelCore.initialize(config, BuildConfig.OTEL_TEST_MODE && spike("prod") == null, BuildConfig.OTEL_DISTRO_VERSION, dir)
    if (spike("crash") != null) spikeCrash()
    if (OtelCore.instance != null && observing.compareAndSet(false, true)) {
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
    }
    return r
  }

  private fun spikeCrash() {
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      val t = System.nanoTime()
      OtelCore.instance!!.loggerProvider!!.get("spike").logRecordBuilder().setEventName("app.crash")
        .setAttribute(io.opentelemetry.api.common.AttributeKey.stringKey("exception.message"), error.message!!)
        .setAttribute(io.opentelemetry.api.common.AttributeKey.stringKey("session.id"), OtelCore.instance!!.sessions.getSessionId()).emit()
      OtelCore.instance!!.forceFlush().join(2, java.util.concurrent.TimeUnit.SECONDS)
      Log.i(TAG, "crash stored in ${(System.nanoTime() - t) / 1000} us")
      previous?.uncaughtException(thread, error)
    }
    Thread { Thread.sleep(2_000); throw IllegalStateException("jvm-crash") }.start()
  }

  @JvmStatic
  @JvmOverloads
  fun tracer(name: String, version: String? = null): Tracer {
    val provider = OtelCore.instance?.tracerProvider ?: OpenTelemetry.noop().tracerProvider
    return provider.tracerBuilder(name).apply { version?.let(::setInstrumentationVersion) }.build()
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
}
