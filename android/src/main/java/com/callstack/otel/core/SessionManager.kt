/*
 * Copyright The OpenTelemetry Authors
 * SPDX-License-Identifier: Apache-2.0
 * Modified by Callstack
 */

package com.callstack.otel.core

import io.opentelemetry.android.session.Session
import io.opentelemetry.android.session.SessionProvider
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.context.Context
import io.opentelemetry.sdk.common.Clock
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.LogRecordProcessor
import io.opentelemetry.sdk.logs.ReadWriteLogRecord
import io.opentelemetry.sdk.trace.ReadWriteSpan
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.SpanProcessor
import kotlin.random.Random
import kotlin.time.Duration

data class LinkedSession(override val id: String, override val startTimestamp: Long, val previousId: String?, val sampled: Boolean) : Session {
  val attributes: Attributes
    get() = Attributes.builder().put("session.id", id).apply { previousId?.let { put("session.previous_id", it) } }.build()
}

class SessionManager(
  private val clock: Clock,
  private val backgroundInactivityTimeout: Duration,
  val maxLifetime: Duration,
  private val sampleRatio: Double,
  private val newId: () -> String,
) : SpanProcessor, LogRecordProcessor, SessionProvider {
  private var session: LinkedSession? = null
  private var foreground = true
  @Volatile var leftForeground = false
    private set
  private var backgroundStartNanos = 0L
  private var expiredOnForeground = false

  @Synchronized fun current(): LinkedSession {
    session?.takeUnless(::hasExpired)?.let { return it }
    expiredOnForeground = false
    backgroundStartNanos = clock.nanoTime()
    return LinkedSession(newId(), clock.now(), session?.id, Random.nextDouble() < sampleRatio).also { session = it }
  }

  override fun getSessionId() = current().id

  @Synchronized fun onForeground() {
    expiredOnForeground = hasTimedOut()
    foreground = true
  }

  @Synchronized fun onBackground() {
    if (foreground) backgroundStartNanos = clock.nanoTime()
    foreground = false
    leftForeground = true
  }

  private fun hasTimedOut() =
    expiredOnForeground ||
      (!foreground && clock.nanoTime() - backgroundStartNanos >= backgroundInactivityTimeout.inWholeNanoseconds)

  private fun hasExpired(s: Session) = clock.now() - s.startTimestamp >= maxLifetime.inWholeNanoseconds || hasTimedOut()

  override fun onStart(parentContext: Context, span: ReadWriteSpan) {
    span.setAllAttributes(current().attributes)
  }

  override fun onEmit(context: Context, record: ReadWriteLogRecord) {
    record.setAllAttributes(current().attributes)
  }

  override fun isStartRequired() = true

  override fun onEnd(span: ReadableSpan) {}

  override fun isEndRequired() = false

  override fun forceFlush() = CompletableResultCode.ofSuccess()

  override fun shutdown() = CompletableResultCode.ofSuccess()

  override fun close() {}
}
