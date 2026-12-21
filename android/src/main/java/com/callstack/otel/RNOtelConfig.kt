package com.callstack.otel

import com.callstack.otel.core.CoreConfig
import io.opentelemetry.api.common.Attributes
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes

class RNOtelConfig {
  var serviceName: String = ""
  var serviceVersion: String? = null
  var resourceAttributes: Map<String, String> = emptyMap()
  private var export = Export()
  private var session = Session()

  class Export {
    var url: String = ""
    var headers: Map<String, String> = emptyMap()
  }

  class Session {
    var backgroundInactivityTimeout: Duration = 15.minutes
    var maxLifetime: Duration = 4.hours
  }

  fun export(block: Export.() -> Unit) {
    export = Export().apply(block)
  }

  fun session(block: Session.() -> Unit) {
    session = Session().apply(block)
  }

  internal fun toCore() = CoreConfig(
    serviceName = serviceName,
    serviceVersion = serviceVersion,
    resourceAttributes = Attributes.builder().apply { resourceAttributes.forEach { (k, v) -> put(k, v) } }.build(),
    exportUrl = export.url,
    exportHeaders = export.headers,
    backgroundInactivityTimeout = session.backgroundInactivityTimeout,
    maxLifetime = session.maxLifetime,
  )
}
