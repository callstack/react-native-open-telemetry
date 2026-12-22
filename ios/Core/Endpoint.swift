import Foundation

func validateExport(traces: SignalExport?, logs: SignalExport?) -> String? {
  let signals = [traces, logs].compactMap { $0 }
  if signals.isEmpty { return "no export url: set traces or logs" }
  return signals.lazy.compactMap { validateExportUrl($0.url) }.first
}

private func validateExportUrl(_ url: String) -> String? {
  guard let u = URL(string: url), let scheme = u.scheme?.lowercased(), ["http", "https"].contains(scheme),
        !(u.host ?? "").isEmpty else {
    return "invalid exportUrl \"\(url)\": expected http(s)://host[:port]"
  }
  return nil
}
