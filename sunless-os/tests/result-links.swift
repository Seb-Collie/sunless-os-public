for value in ["https://example.com/report", "http://example.com/a%20b", "mailto:hello@example.com"] {
    precondition(resultExternalURL(value) != nil, "Rejected safe URL: \(value)")
}
for value in ["javascript:alert(1)", "file:///tmp/a", "data:text/html,evil", "//example.com", "https://user:pass@example.com", "https://example.com/%0aevil", "https://example.com/%5cpath", "https://", "mailto:", "https://example.com/\n"] {
    precondition(resultExternalURL(value) == nil, "Accepted unsafe URL: \(value)")
}
print("Native result URL policy: 13 checks passed")
