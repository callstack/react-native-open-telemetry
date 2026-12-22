package com.callstack.otel.core

import io.opentelemetry.api.common.Attributes
import kotlin.time.Duration

val EVERY_URL = listOf("*")

data class CoreConfig(
  val serviceName: String,
  val serviceVersion: String? = null,
  val resourceAttributes: Attributes = Attributes.empty(),
  val exportUrl: String,
  val exportHeaders: Map<String, String> = emptyMap(),
  val backgroundInactivityTimeout: Duration? = null,
  val maxLifetime: Duration? = null,
  val sampleRatio: Double = 1.0,
  val traceRatio: Double = 1.0,
  val ignoreUrls: List<String> = emptyList(),
  val propagateTraceHeaderCorsUrls: List<String> = EVERY_URL,
)

data class InitResult(
  val alreadyInitialized: Boolean,
  val testMode: Boolean,
  val error: String? = null,
  val traceRatio: Double = 1.0,
  val ignoreUrls: List<String> = emptyList(),
  val propagateTraceHeaderCorsUrls: List<String> = EVERY_URL,
)

fun validateTraceRatio(ratio: Double): String? =
  if (ratio in 0.0..1.0) null else "invalid traceRatio $ratio: expected 0 to 1"
