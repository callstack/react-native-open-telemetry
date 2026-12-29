package com.callstack.otel

import com.callstack.otel.core.CoreConfig
import com.callstack.otel.core.EVERY_URL
import com.callstack.otel.core.SignalExport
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
  private var diskBuffering = DiskBuffering()

  open class ExportOptions {
    var headers: Map<String, String> = emptyMap()
    var timeout: Duration? = null
    var compression: String? = null
  }

  class Export : ExportOptions() {
    internal var traces = Signal()
      private set
    internal var logs = Signal()
      private set
    internal var metrics = Signal()
      private set

    fun traces(block: Signal.() -> Unit) {
      traces = Signal().apply(block)
    }

    fun logs(block: Signal.() -> Unit) {
      logs = Signal().apply(block)
    }

    fun metrics(block: Signal.() -> Unit) {
      metrics = Signal().apply(block)
    }
  }

  class Signal : ExportOptions() {
    var url: String = ""

    internal fun toCore(shared: ExportOptions) =
      if (url.isEmpty()) null
      else SignalExport(url, shared.headers + headers, timeout ?: shared.timeout, compression ?: shared.compression)
  }

  class Session {
    var backgroundInactivityTimeout: Duration? = null
    var maxLifetime: Duration? = null
    var sampleRatio: Double = 1.0
  }

  class DiskBuffering {
    var enabled: Boolean = true
  }

  fun export(block: Export.() -> Unit) {
    export = Export().apply(block)
  }

  fun session(block: Session.() -> Unit) {
    session = Session().apply(block)
  }

  fun diskBuffering(block: DiskBuffering.() -> Unit) {
    diskBuffering = DiskBuffering().apply(block)
  }

  internal fun toCore() = CoreConfig(
    serviceName = serviceName,
    serviceVersion = serviceVersion,
    resourceAttributes = Attributes.builder().apply { resourceAttributes.forEach { (k, v) -> put(k, v) } }.build(),
    traces = export.traces.toCore(export),
    logs = export.logs.toCore(export),
    metrics = export.metrics.toCore(export),
    backgroundInactivityTimeout = session.backgroundInactivityTimeout,
    maxLifetime = session.maxLifetime,
    sampleRatio = session.sampleRatio,
    traceRatio = traceRatio,
    ignoreUrls = ignoreUrls,
    propagateTraceHeaderCorsUrls = propagateTraceHeaderCorsUrls,
    diskBuffering = diskBuffering.enabled,
  )
}
