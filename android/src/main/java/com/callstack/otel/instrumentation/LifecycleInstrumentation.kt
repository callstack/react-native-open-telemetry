package com.callstack.otel.instrumentation

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.callstack.otel.core.DISTRO_NAME
import com.callstack.otel.core.DeviceClock
import io.opentelemetry.android.OpenTelemetryRum
import io.opentelemetry.android.instrumentation.AndroidInstrumentation
import io.opentelemetry.context.Context as OtelContext
import java.util.concurrent.TimeUnit

class LifecycleInstrumentation : AndroidInstrumentation {
  override val name = "lifecycle"

  override fun install(context: Context, openTelemetryRum: OpenTelemetryRum) {
    val logger = openTelemetryRum.openTelemetry.logsBridge.get("$DISTRO_NAME/$name")
    fun emit(state: String) = logger.logRecordBuilder()
      .setContext(OtelContext.root())
      .setTimestamp(DeviceClock.now(), TimeUnit.NANOSECONDS)
      .setEventName("device.app.lifecycle")
      .setAttribute("android.app.state", state)
      .emit()
    Handler(Looper.getMainLooper()).post {
      ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
        override fun onStart(owner: LifecycleOwner) = emit("foreground")
        override fun onStop(owner: LifecycleOwner) = emit("background")
      })
    }
  }
}
