package com.callstack.otel.core

import io.opentelemetry.api.common.Attributes
import kotlin.time.Duration

data class CoreConfig(
  val serviceName: String,
  val serviceVersion: String? = null,
  val resourceAttributes: Attributes = Attributes.empty(),
  val exportUrl: String,
  val exportHeaders: Map<String, String> = emptyMap(),
  val backgroundInactivityTimeout: Duration? = null,
  val maxLifetime: Duration? = null,
)

data class InitResult(val alreadyInitialized: Boolean, val testMode: Boolean, val error: String? = null)
