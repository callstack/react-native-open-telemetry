package com.callstack.otel.core

import io.opentelemetry.api.common.Attributes
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes

data class CoreConfig(
  val serviceName: String,
  val serviceVersion: String? = null,
  val resourceAttributes: Attributes = Attributes.empty(),
  val exportUrl: String,
  val exportHeaders: Map<String, String> = emptyMap(),
  val backgroundInactivityTimeout: Duration = 15.minutes,
  val maxLifetime: Duration = 4.hours,
)

data class InitResult(val alreadyInitialized: Boolean, val testMode: Boolean, val error: String? = null)
