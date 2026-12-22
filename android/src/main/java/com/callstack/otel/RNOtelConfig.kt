package com.callstack.otel

import com.callstack.otel.core.CoreConfig
import com.callstack.otel.core.EVERY_URL
import io.opentelemetry.api.common.Attributes
import kotlin.time.Duration

class RNOtelConfig {
  var serviceName: String = ""
  var serviceVersion: String? = null
  var resourceAttributes: Map<String, String> = emptyMap()
  var traceRatio: Double = 1.0
  var ignoreUrls: List<String> = emptyList()
  var propagateTraceHeaderCorsUrls: List<String> = EVERY_URL
  private var export = Export()
  private var session = Session()

  class Export {
    var url: String = ""
    var headers: Map<String, String> = emptyMap()
  }

  class Session {
    var backgroundInactivityTimeout: Duration? = null
    var maxLifetime: Duration? = null
    var sampleRatio: Double = 1.0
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
    sampleRatio = session.sampleRatio,
    traceRatio = traceRatio,
    ignoreUrls = ignoreUrls,
    propagateTraceHeaderCorsUrls = propagateTraceHeaderCorsUrls,
  )
}
