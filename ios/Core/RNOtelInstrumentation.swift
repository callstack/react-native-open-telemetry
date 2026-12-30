public protocol RNOtelInstrumentation {
  var name: String { get }
  func install()
}
