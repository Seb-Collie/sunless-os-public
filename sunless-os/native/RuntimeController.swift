import Foundation

/// Owns only the Sunless worker launched by this app, never an existing Dot chat.
final class RuntimeController {
    private var process: Process?
    private var input: FileHandle?
    private let queue = DispatchQueue(label: "local.sunless.runtime")
    private var buffer = Data()
    private var stopping = false
    var receive: (([String:Any]) -> Void)?

    func start(script: URL, root: URL, store: URL, providerVerificationFlag: String? = nil) {
        guard process == nil else { return }
        let child = Process(), stdin = Pipe(), stdout = Pipe(), stderr = Pipe()
        child.executableURL = URL(fileURLWithPath:"/usr/bin/python3")
        child.arguments = [script.path, "--store", store.path, "--root", root.path] + (providerVerificationFlag.map { [$0] } ?? [])
        child.currentDirectoryURL = root
        var environment = ProcessInfo.processInfo.environment
        environment["PYTHONUNBUFFERED"] = "1"
        environment["PYTHONDONTWRITEBYTECODE"] = "1"
        child.environment = environment
        child.standardInput = stdin; child.standardOutput = stdout; child.standardError = stderr
        input = stdin.fileHandleForWriting
        stdout.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty else { handle.readabilityHandler = nil; return }
            self?.queue.async { [weak self] in
                guard let self = self else { return }
                self.buffer.append(data)
                while let newline = self.buffer.firstIndex(of:10) {
                    let line = self.buffer.prefix(upTo:newline)
                    self.buffer.removeSubrange(...newline)
                    guard let message = try? JSONSerialization.jsonObject(with:line) as? [String:Any] else { continue }
                    DispatchQueue.main.async { self.receive?(message) }
                }
                if self.buffer.count > 4_000_000 { self.buffer.removeAll() }
            }
        }
        // Drain diagnostics without exposing credentials or raw model traffic in the UI.
        stderr.fileHandleForReading.readabilityHandler = { handle in
            if handle.availableData.isEmpty { handle.readabilityHandler = nil }
        }
        child.terminationHandler = { [weak self] child in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.process = nil; self.input = nil
                if !self.stopping {
                    self.receive?(["type":"runtime", "status":"error", "message":"Sunless runtime stopped (\(child.terminationStatus)). Reopen Sunless OS to reconnect. Interrupted goals can be retried."])
                }
            }
        }
        do { try child.run(); process = child }
        catch {
            input = nil
            receive?(["type":"runtime", "status":"error", "message":"Could not start the local Sunless runtime: \(error.localizedDescription)"])
        }
    }
    @discardableResult func send(_ action: [String:Any]) -> Bool {
        guard let child = process, child.isRunning, let input = input,
              var data = try? JSONSerialization.data(withJSONObject:action) else { return false }
        data.append(10)
        queue.async { try? input.write(contentsOf:data) }
        return true
    }
    func stop() {
        stopping = true
        guard let child = process, child.isRunning else { return }
        _ = send(["action":"shutdown"])
        let deadline = Date().addingTimeInterval(12)
        while child.isRunning && Date() < deadline { Thread.sleep(forTimeInterval:0.05) }
        if child.isRunning { child.terminate() }
        try? input?.close()
    }
}
