package com.callstack.otel.core

import io.opentelemetry.android.OpenTelemetryRum
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.Attributes

internal class CoreRum(val core: OtelCore, override val openTelemetry: OpenTelemetry) : OpenTelemetryRum {
  override val sessionProvider = core.sessions
  override val clock = DeviceClock
  override fun emitEvent(eventName: String, body: String, attributes: Attributes) =
    openTelemetry.logsBridge.get("io.opentelemetry.rum.events").logRecordBuilder()
      .setEventName(eventName).setBody(body).setAllAttributes(attributes).emit()
  override fun shutdown() {}
}

internal val OpenTelemetryRum.core get() = (this as CoreRum).core
