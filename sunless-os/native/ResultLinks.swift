import Foundation

// Only explicit clicks in rendered results use this external-link route.
func resultExternalURL(_ value: String) -> URL? {
    guard value.count <= 8192, !value.contains("\\"),
          let decoded = value.removingPercentEncoding, !decoded.contains("\\"),
          decoded.rangeOfCharacter(from: .controlCharacters) == nil,
          value.rangeOfCharacter(from: .controlCharacters) == nil,
          let url = URL(string: value), let scheme = url.scheme?.lowercased(),
          ["https", "http", "mailto"].contains(scheme) else { return nil }
    if scheme == "mailto" { return url.path.isEmpty ? nil : url }
    guard let host = url.host, !host.isEmpty, url.user == nil, url.password == nil else { return nil }
    return url
}
