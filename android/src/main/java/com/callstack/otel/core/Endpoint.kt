package com.callstack.otel.core

import java.net.URI

internal fun validateExport(config: CoreConfig): String? {
  val signals = listOfNotNull(config.traces, config.logs, config.metrics)
  if (signals.isEmpty()) return "no export url: set traces, logs or metrics"
  return signals.firstNotNullOfOrNull { validateExportUrl(it.url) }
}

private fun validateExportUrl(url: String): String? {
  val u = try { URI(url) } catch (e: Exception) { return "invalid exportUrl: ${e.message}" }
  val host = u.host ?: u.rawAuthority?.substringAfterLast('@')?.substringBefore(':')
  if (u.scheme?.lowercase() !in setOf("http", "https") || host.isNullOrEmpty()) {
    return "invalid exportUrl \"$url\": expected http(s)://host[:port]"
  }
  return null
}
