import Foundation

func validateExport(_ config: CoreConfig) -> String? {
  if config.signals.isEmpty { return "no export url: set traces, logs or metrics" }
  return config.signals.lazy.compactMap { validateExportUrl($0.url) ?? validateExportSettings($0) }.first
}

private func validateExportSettings(_ export: SignalExport) -> String? {
  if !(export.timeout > 0) { return "invalid export timeout \(export.timeout): expected more than 0" }
  if !["gzip", "none"].contains(export.compression) {
    return "invalid export compression \"\(export.compression)\": expected gzip or none"
  }
  return nil
}

private func validateExportUrl(_ url: String) -> String? {
  guard let u = URL(string: url), let scheme = u.scheme?.lowercased(), ["http", "https"].contains(scheme),
        !(u.host ?? "").isEmpty else {
    return "invalid exportUrl \"\(url)\": expected http(s)://host[:port]"
  }
  return nil
}
