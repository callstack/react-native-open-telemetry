/*
 * Copyright The OpenTelemetry Authors
 * SPDX-License-Identifier: Apache-2.0
 * Modified by Callstack
 */

package com.callstack.otel.core

import io.opentelemetry.android.session.Session
import io.opentelemetry.android.session.SessionObserver
import io.opentelemetry.android.session.SessionProvider
import io.opentelemetry.android.session.SessionPublisher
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

private val NO_SESSION = LinkedSession(id = "", startTimestamp = 0, previousId = null, sampled = false)

class SessionManager(
  private val clock: Clock,
  private val backgroundInactivityTimeout: Duration,
  val maxLifetime: Duration,
  private val sampleRatio: Double,
  private val newId: () -> String,
) : SpanProcessor, SessionProvider, SessionPublisher {
  private var session: LinkedSession? = null
  private var foreground = true
  @Volatile var leftForeground = false
    private set
  private var backgroundStartNanos = 0L
  private var expiredOnForeground = false
  private val observers = mutableListOf<SessionObserver>()

  @Synchronized override fun addObserver(observer: SessionObserver) {
    observer.onSessionStarted(current(), NO_SESSION)
    observers.add(observer)
  }

  @Synchronized fun current(): LinkedSession {
    session?.takeUnless(::hasExpired)?.let { return it }
    expiredOnForeground = false
    backgroundStartNanos = clock.nanoTime()
    val ended = session
    return LinkedSession(newId(), clock.now(), ended?.id, Random.nextDouble() < sampleRatio).also { started ->
      session = started
      Context.root().makeCurrent().use {
        observers.forEach {
          ended?.let(it::onSessionEnded)
          it.onSessionStarted(started, ended ?: NO_SESSION)
        }
      }
    }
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

  override fun isStartRequired() = true

  override fun onEnd(span: ReadableSpan) {}

  override fun isEndRequired() = false
}
