import Foundation

func validateExport(_ config: CoreConfig) -> String? {
  if config.signals.isEmpty { return "no export url: set traces, logs or metrics" }
  return config.signals.lazy.compactMap { validateExportUrl($0.url) }.first
}

private func validateExportUrl(_ url: String) -> String? {
  guard let u = URL(string: url), let scheme = u.scheme?.lowercased(), ["http", "https"].contains(scheme),
        !(u.host ?? "").isEmpty else {
    return "invalid exportUrl \"\(url)\": expected http(s)://host[:port]"
  }
  return nil
}
