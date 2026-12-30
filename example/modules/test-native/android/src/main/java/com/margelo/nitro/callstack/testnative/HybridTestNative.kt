package com.margelo.nitro.callstack.testnative

import android.os.Handler
import android.os.Looper
import androidx.annotation.Keep
import com.callstack.otel.RNOtel
import com.facebook.proguard.annotations.DoNotStrip
import com.facebook.react.ReactApplication
import com.margelo.nitro.NitroModules
import com.margelo.nitro.core.Promise
import io.opentelemetry.api.baggage.Baggage
import io.opentelemetry.api.common.Attributes
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

private const val UNTIL_TAP_IS_CONFIRMED_MS = 1_000L
private const val UNTIL_IN_BACKGROUND_MS = 4_000L

@DoNotStrip
@Keep
class HybridTestNative : HybridTestNativeSpec() {
  override fun doWork(traceparent: String, start: DoubleArray, end: DoubleArray): String {
    val span = RNOtel.tracer("test-native").spanBuilder("native.work")
      .setParent(RNOtel.contextFrom(traceparent))
      .setStartTimestamp(nanos(start), TimeUnit.NANOSECONDS)
      .startSpan()
    span.end(nanos(end), TimeUnit.NANOSECONDS)
    return RNOtel.traceparentOf(span)
  }

  override fun doNestedWork(name: String, start: DoubleArray, end: DoubleArray) {
    val tracer = RNOtel.tracer("test-native")
    val span = tracer.spanBuilder(name).setNoParent().setStartTimestamp(nanos(start), TimeUnit.NANOSECONDS).startSpan()
    span.setAttribute("note", "x".repeat(50))
    for (event in listOf("first", "second")) span.addEvent(event, nanos(start), TimeUnit.NANOSECONDS)
    span.makeCurrent().use {
      tracer.spanBuilder("$name.child").setStartTimestamp(nanos(start), TimeUnit.NANOSECONDS).startSpan().end(nanos(end), TimeUnit.NANOSECONDS)
    }
    span.end(nanos(end), TimeUnit.NANOSECONDS)
    RNOtel.meter("test-native").histogramBuilder("$name.duration").setExplicitBucketBoundariesAdvice(listOf(10.0)).build().record(7.0)
  }

  private val http = RNOtel.callFactory(OkHttpClient())

  override fun request(url: String, traceparent: String): Promise<String> {
    val promise = Promise<String>()
    val request = Request.Builder().url(url).post(ByteArray(0).toRequestBody()).build()
    RNOtel.contextFrom(traceparent).with(Baggage.builder().put("tenant", "acme").build()).makeCurrent().use {
      http.newCall(request).enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) = promise.reject(e)

        override fun onResponse(call: Call, response: Response) = response.use { promise.resolve(it.body!!.string()) }
      })
    }
    return promise
  }

  override fun count(meter: String, name: String, value: Double, attributes: Map<String, String>) {
    val tags = Attributes.builder().apply { attributes.forEach { (key, tag) -> put(key, tag) } }.build()
    RNOtel.meter(meter).counterBuilder(name).build().add(value.toLong(), tags)
  }

  override fun log(scope: String, body: String, traceparent: String) {
    RNOtel.contextFrom(traceparent).makeCurrent().use {
      RNOtel.logger(scope).logRecordBuilder()
        .setSeverity(io.opentelemetry.api.logs.Severity.INFO)
        .setBody(body)
        .setAttribute("order.id", "own")
        .emit()
    }
  }

  override fun reload() {
    (NitroModules.applicationContext?.applicationContext as? ReactApplication)?.reactHost?.reload("verify")
  }

  override fun crash(kind: String) {
    val delay = if (kind == "freeze in background") UNTIL_IN_BACKGROUND_MS else UNTIL_TAP_IS_CONFIRMED_MS
    Handler(Looper.getMainLooper()).postDelayed({
      when (kind) {
        "freeze" -> Thread.sleep(9_000)
        "freeze in background" -> Thread.sleep(25_000)
        "cpp" -> crashInCpp()
        "unreportable" -> throw object : RuntimeException() {
          override val message get() = throw IllegalStateException("no message")
        }
        else -> throw IllegalStateException(kind)
      }
    }, delay)
  }

  private external fun crashInCpp()

  private fun nanos(t: DoubleArray) = t[0].toLong() * 1_000_000_000L + t[1].toLong()
}
