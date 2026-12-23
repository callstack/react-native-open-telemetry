import Foundation
import OpenTelemetryProtocolExporterHttp

private let retryableStatuses: Set<Int> = [429, 502, 503, 504]

struct OtlpClient: HTTPClient {
  private let session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.urlCache = nil
    return URLSession(configuration: configuration)
  }()

  func send(request: URLRequest, completion: @escaping (Result<HTTPURLResponse, Error>) -> Void) {
    nonisolated(unsafe) let completion = completion
    session.dataTask(with: request) { _, response, error in
      completion(Result { try finalResponse(response, error) })
    }.resume()
  }

  func send(request: URLRequest) async throws -> HTTPURLResponse {
    try finalResponse(try await session.data(for: request).1, nil)
  }
}

private func finalResponse(_ response: URLResponse?, _ error: Error?) throws -> HTTPURLResponse {
  guard let http = response as? HTTPURLResponse, !retryableStatuses.contains(http.statusCode) else {
    throw error ?? URLError(.badServerResponse)
  }
  return http
}
