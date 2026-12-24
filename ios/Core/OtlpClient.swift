import Foundation
import OpenTelemetryProtocolExporterHttp

private let retryableStatuses: Set<Int> = [429, 502, 503, 504]

final class OtlpClient: HTTPClient, @unchecked Sendable {
  private let lock = NSLock()
  private var isOpen = true
  private lazy var session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.urlCache = nil
    return URLSession(configuration: configuration)
  }()

  func whileOpen<T>(_ body: () -> T) -> T? { lock.withLock { isOpen ? body() : nil } }

  func close(_ deleteStored: () -> Void) {
    lock.withLock {
      isOpen = false
      deleteStored()
    }
    session.invalidateAndCancel()
  }

  func send(request: URLRequest, completion: @escaping (Result<HTTPURLResponse, Error>) -> Void) {
    nonisolated(unsafe) let completion = completion
    let sending: Void? = whileOpen {
      session.dataTask(with: request) { _, response, error in
        completion(Result { try finalResponse(response, error) })
      }.resume()
    }
    if sending == nil { completion(.failure(URLError(.cancelled))) }
  }

  func send(request: URLRequest) async throws -> HTTPURLResponse {
    try await withCheckedThrowingContinuation { continuation in
      send(request: request) { continuation.resume(with: $0) }
    }
  }
}

private func finalResponse(_ response: URLResponse?, _ error: Error?) throws -> HTTPURLResponse {
  guard let http = response as? HTTPURLResponse, !retryableStatuses.contains(http.statusCode) else {
    throw error ?? URLError(.badServerResponse)
  }
  return http
}
