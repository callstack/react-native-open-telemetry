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
  private val maxLifetime: Duration,
  private val sampleRatio: Double,
  private val newId: () -> String,
) : SpanProcessor, SessionProvider {
  private var session: LinkedSession? = null
  private var foreground = true
  @Volatile var startInterrupted = false
    private set
  private var backgroundStartNanos = 0L
  private var expiredOnForeground = false
  private var enabled = false

  @Synchronized fun setEnabled(enabled: Boolean) {
    this.enabled = enabled
    session = null
    if (!enabled) startInterrupted = true
  }

  @Synchronized fun current(): LinkedSession? {
    if (!enabled) return null
    session?.takeUnless(::hasExpired)?.let { return it }
    expiredOnForeground = false
    backgroundStartNanos = clock.nanoTime()
    return LinkedSession(newId(), clock.now(), session?.id, Random.nextDouble() < sampleRatio).also { session = it }
  }

  override fun getSessionId() = current()?.id.orEmpty()

  @Synchronized fun onForeground() {
    expiredOnForeground = hasTimedOut()
    foreground = true
  }

  @Synchronized fun onBackground() {
    if (foreground) backgroundStartNanos = clock.nanoTime()
    foreground = false
    startInterrupted = true
  }

  private fun hasTimedOut() =
    expiredOnForeground ||
      (!foreground && clock.nanoTime() - backgroundStartNanos >= backgroundInactivityTimeout.inWholeNanoseconds)

  private fun hasExpired(s: Session) = clock.now() - s.startTimestamp >= maxLifetime.inWholeNanoseconds || hasTimedOut()

  override fun onStart(parentContext: Context, span: ReadWriteSpan) {
    current()?.let { span.setAllAttributes(it.attributes) }
  }

  override fun isStartRequired() = true

  override fun onEnd(span: ReadableSpan) {}

  override fun isEndRequired() = false
}
