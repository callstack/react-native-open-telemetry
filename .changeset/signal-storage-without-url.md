---
"react-native-open-telemetry": patch
---

A signal whose export url was removed now has its stored telemetry deleted at init, like storage turned off did for every
signal. Before, a signal's storage folder opened only when that signal had a url, so telemetry stored while the url was set
stayed on the device forever, neither sent nor deleted.