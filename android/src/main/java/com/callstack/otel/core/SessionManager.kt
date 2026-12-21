/*
 * Copyright The OpenTelemetry Authors
 * SPDX-License-Identifier: Apache-2.0
 */

package com.callstack.otel.core

import io.opentelemetry.context.Context
import io.opentelemetry.sdk.common.Clock
import io.opentelemetry.sdk.trace.IdGenerator
import io.opentelemetry.sdk.trace.ReadWriteSpan
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.SpanProcessor
import kotlin.time.Duration

data class Session(val id: String, val previousId: String?, val startEpochNanos: Long)

class SessionManager(
  private val clock: Clock,
  private val backgroundInactivityTimeout: Duration,
  val maxLifetime: Duration,
  private val ids: IdGenerator,
) : SpanProcessor {
  private var session: Session? = null
  private var foreground = true
  private var backgroundStartNanos = 0L
  private var expiredOnForeground = false

  @Synchronized fun current(): Session {
    session?.takeUnless(::hasExpired)?.let { return it }
    expiredOnForeground = false
    backgroundStartNanos = clock.nanoTime()
    return Session(ids.generateTraceId(), session?.id, clock.now()).also { session = it }
  }

  @Synchronized fun onForeground() {
    expiredOnForeground = hasTimedOut()
    foreground = true
  }

  @Synchronized fun onBackground() {
    if (foreground) backgroundStartNanos = clock.nanoTime()
    foreground = false
  }

  private fun hasTimedOut() =
    expiredOnForeground ||
      (!foreground && clock.nanoTime() - backgroundStartNanos >= backgroundInactivityTimeout.inWholeNanoseconds)

  private fun hasExpired(s: Session) = clock.now() - s.startEpochNanos >= maxLifetime.inWholeNanoseconds || hasTimedOut()

  override fun onStart(parentContext: Context, span: ReadWriteSpan) {
    val s = current()
    span.setAttribute("session.id", s.id)
    s.previousId?.let { span.setAttribute("session.previous_id", it) }
  }

  override fun isStartRequired() = true

  override fun onEnd(span: ReadableSpan) {}

  override fun isEndRequired() = false
}
