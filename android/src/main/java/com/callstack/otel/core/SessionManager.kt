/*
 * Copyright The OpenTelemetry Authors
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modified by Callstack: trimmed from opentelemetry-android v1.9.0 (9ff70d1), SessionManager.kt and SessionIdTimeoutHandler.kt.
 */

package com.callstack.otel.core

import io.opentelemetry.android.session.Session
import io.opentelemetry.android.session.SessionProvider
import io.opentelemetry.context.Context
import io.opentelemetry.sdk.common.Clock
import io.opentelemetry.sdk.trace.ReadWriteSpan
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.SpanProcessor
import kotlin.time.Duration

data class LinkedSession(override val id: String, override val startTimestamp: Long, val previousId: String?) : Session

class SessionManager(
  private val clock: Clock,
  private val backgroundInactivityTimeout: Duration,
  val maxLifetime: Duration,
  private val newId: () -> String,
) : SpanProcessor, SessionProvider {
  private var session: LinkedSession? = null
  private var foreground = true
  private var backgroundStartNanos = 0L
  private var expiredOnForeground = false

  @Synchronized fun current(): LinkedSession {
    session?.takeUnless(::hasExpired)?.let { return it }
    expiredOnForeground = false
    backgroundStartNanos = clock.nanoTime()
    return LinkedSession(newId(), clock.now(), session?.id).also { session = it }
  }

  override fun getSessionId() = current().id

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

  private fun hasExpired(s: Session) = clock.now() - s.startTimestamp >= maxLifetime.inWholeNanoseconds || hasTimedOut()

  override fun onStart(parentContext: Context, span: ReadWriteSpan) {
    val s = current()
    span.setAttribute("session.id", s.id)
    s.previousId?.let { span.setAttribute("session.previous_id", it) }
  }

  override fun isStartRequired() = true

  override fun onEnd(span: ReadableSpan) {}

  override fun isEndRequired() = false
}
