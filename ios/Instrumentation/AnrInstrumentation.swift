import Foundation
@_implementationOnly import KSCrashRecording
@_implementationOnly import KSCrashRecordingCore
import OpenTelemetryApi
import OpenTelemetrySdk

private let checksIn5Seconds = 19
private let maxFrames = 200

public final class AnrInstrumentation: RNOtelInstrumentation {
  public let name = "anr"
  private var observer: Any?

  public init() {}

  public func install() {
    guard installCrashReporter() else { return }
    let logger = RNOtel.logger("\(distroName)/\(name)")
    var checks = 0
    observer = KSCrash.shared.addHangObserver { change, start, now in
      checks = change == .updated ? checks + 1 : 0
      if checks == checksIn5Seconds, Self.isAppVisible {
        Self.report(to: logger, startedAt: Date(timeIntervalSinceNow: -Double(now - start) / 1e9))
      }
    }
  }

  private static var isAppVisible: Bool {
    let state = AppStateTracker.shared.transitionState
    let neverOpened = AppStartInstrumentation.startedInBackground && state.rawValue <= AppTransitionState.launching.rawValue
    return state.isUserPerceptible() && !neverOpened
  }

  private static func report(to logger: Logger, startedAt: Date) {
    let frames = mainThreadFrames()
    let blocking = frames.first(where: \.isInApp) ?? frames.first
    logger.logRecordBuilder()
      .setEventName("device.anr")
      .setTimestamp(startedAt)
      .setSeverity(.error)
      .setAttributes([
        "exception.type": .string("anr"),
        "exception.message": .string("Hang detected at \(blocking.map { "\($0.image) + \($0.offset)" } ?? "unknown location")"),
        "exception.stacktrace": .string(stackTrace(frames)),
      ])
      .emit()
    DispatchQueue.global(qos: .userInitiated).async { OtelCore.instance?.flush(timeoutMs: 10_000) }
  }

  private struct Frame {
    let address: UInt
    let image: String
    let imageAddress: UInt
    let isInApp: Bool
    let binaryImage: String?
    var offset: UInt { address - imageAddress }
  }

  private static func mainThreadFrames() -> [Frame] {
    var addresses = [UInt](repeating: 0, count: maxFrames)
    let count = captureBacktrace(machThread: thread_t(ksthread_main()), addresses: &addresses, count: Int32(maxFrames))
    return addresses.prefix(Int(count)).map { address in
      var symbol = SymbolInformation()
      _ = symbolicate(address: address, result: &symbol)
      let path = symbol.imageName.map { String(cString: $0) } ?? "???"
      let image = (path as NSString).lastPathComponent
      return Frame(address: address, image: image, imageAddress: symbol.imageAddress, isInApp: path.contains(".app/"),
                   binaryImage: symbol.imageUUID.map { uuid in
                     let arch = kscpu_archForCPU(symbol.imageCpuType, symbol.imageCpuSubType).map { String(cString: $0) } ?? "???"
                     let id = (0..<16).map { String(format: "%02x", uuid[$0]) }.joined()
                     return String(format: "0x%lx - 0x%llx %@ %@  <%@> %@", symbol.imageAddress,
                                   UInt64(symbol.imageAddress) + symbol.imageSize - 1, image, arch, id, path)
                   })
    }
  }

  private static func stackTrace(_ frames: [Frame]) -> String {
    let lines = frames.enumerated().map { index, frame in
      String(format: "%-4d%@\t0x%016lx 0x%lx + %lu", index, frame.image, frame.address, frame.imageAddress, frame.offset)
    }
    var listed = Set<String>()
    let images = frames.compactMap(\.binaryImage).filter { listed.insert($0).inserted }
    return (["Thread 0 name:  main", "Thread 0:"] + lines + ["", "Binary Images:"] + images).joined(separator: "\n")
  }
}
