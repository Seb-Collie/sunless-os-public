import Cocoa
import CryptoKit
import WebKit
import Darwin

final class BridgeProcessResult {
    let lock = NSLock()
    var output = Data()
    var errors = Data()
    var timedOut = false
}

func ledgerDirectory(for project: URL) -> URL? {
    let marker = project.appendingPathComponent(".sunless-location.json")
    do {
        let data = try Data(contentsOf:marker)
        guard data.count <= 65536,
              let location = try JSONSerialization.jsonObject(with:data) as? [String:Any],
              let version = location["version"] as? NSNumber,
              CFGetTypeID(version) != CFBooleanGetTypeID(), version.intValue == 1,
              version.doubleValue == 1,
              let path = location["store"] as? String, path.hasPrefix("/"), !path.contains("\0") else { return nil }
        let directory = URL(fileURLWithPath:path).standardizedFileURL
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath:directory.path, isDirectory:&isDirectory), isDirectory.boolValue else { return nil }
        return directory
    } catch {
        let failure = error as NSError
        if failure.domain == NSCocoaErrorDomain && failure.code == NSFileReadNoSuchFileError,
           (try? FileManager.default.destinationOfSymbolicLink(atPath:marker.path)) == nil {
            return project.appendingPathComponent(".sunless")
        }
        return nil
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: WKWebView!
    var timer: Timer?
    var revision: Int = -1
    var lastStateData: Data?
    var lastAcceptedState: [String:Any]?
    var lastAcceptedSpireScope: String?
    var acceptedRecordIDs: [String:Set<String>] = [:]
    var ledgerWritable = false
    var ledgerMessage = "Waiting for the local ledger."
    var sentEmptyState = false
    var lastExternalActivityFingerprint: String?
    var lastExternalActivityEmission: TimeInterval?
    let externalActivityReadReceiptInterval: TimeInterval = 12
    var verificationStore: URL?
    var ownsVerificationStore = false
    var verificationFinished = false
    var verificationCaptureStarted = false
    let runtime = RuntimeController()
    var runtimeStatus: [String:Any] = ["type":"runtime", "status":"starting", "message":"Connecting to Sunless…"]
    var pendingApprovals: [String:[String:Any]] = [:]
    var showVerificationWindow: Bool { CommandLine.arguments.contains("--show-verification") }
    var backgroundLaunch: Bool { CommandLine.arguments.contains("--background") }
    var verifyingRuntime: Bool { CommandLine.arguments.contains("--verify-runtime") }
    var executionRoot: URL? { verifyingRuntime ? verificationStore?.appendingPathComponent("workspace") : projectRoot }
    func runtimeMessage(_ message: [String:Any]) {
        if message["type"] as? String == "runtime" { runtimeStatus = message }
        if message["type"] as? String == "approval", let id = message["approvalId"] as? String { pendingApprovals[id] = message }
        if message["type"] as? String == "approvalResolved", let id = message["approvalId"] as? String { pendingApprovals.removeValue(forKey:id) }
        send(message); refresh()
    }
    func startRuntime() {
        guard !verifying || verifyingRuntime, let root = projectRoot, let work = executionRoot, let store = stateDirectory else { return }
        runtime.receive = { [weak self] message in self?.runtimeMessage(message) }
        let providerFlag = verifyingRuntime ? ["--simulate-provider", "--grok-build-smoke"].first(where: { CommandLine.arguments.contains($0) }) : nil
        runtime.start(script:root.appendingPathComponent("sunless-os/bridge/runtime.py"), root:work, store:store, providerVerificationFlag:providerFlag)
    }
    var verifyingInbox: Bool { CommandLine.arguments.contains("--verify-inbox") }
    var verifyingUI: Bool { CommandLine.arguments.contains("--verify-ui") }
    var verifying: Bool { verifyingInbox || verifyingUI || verifyingRuntime || CommandLine.arguments.contains("--verify") }
    var isolatedTestPrefix: String {
        URL(fileURLWithPath:"/private/tmp").resolvingSymlinksInPath().standardizedFileURL.path + "/sunless-test-"
    }
    var projectRoot: URL? {
        guard let file = Bundle.main.url(forResource: "project", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let config = try? JSONSerialization.jsonObject(with: data) as? [String:String],
              let path = config["root"] else { return nil }
        return URL(fileURLWithPath: path).standardizedFileURL
    }
    var stateDirectory: URL? {
        if verifyingInbox || verifyingUI || verifyingRuntime { return verificationStore }
        guard let root = projectRoot else { return nil }
        return ledgerDirectory(for:root)
    }
    func send(_ value: [String:Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: value), let json = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.SunlessBridge && window.SunlessBridge.receive(\(json))", completionHandler: nil)
    }
    func hookHealth(_ directory: URL?) -> [String:Any] {
        guard let file = directory?.appendingPathComponent("hook-health.json"),
              let data = try? Data(contentsOf:file), data.count <= 65536,
              let receipt = try? JSONSerialization.jsonObject(with:data) as? [String:Any] else { return [:] }
        var safe: [String:Any] = [:]
        for key in ["receivedAt", "event", "outcome", "lastPersistedAt", "errorType"] {
            if let value = receipt[key] as? String { safe[key] = String(value.prefix(160)) }
        }
        if let count = receipt["count"] as? Int, count >= 0 { safe["count"] = count }
        if let fields = receipt["fields"] as? [String] { safe["fields"] = fields.prefix(40).map { String($0.prefix(80)) } }
        if let events = receipt["events"] as? [String:[String:Any]], let prompt = events["UserPromptSubmit"] {
            var saved: [String:Any] = [:]
            for key in ["receivedAt", "outcome", "errorType"] {
                if let value = prompt[key] as? String { saved[key] = String(value.prefix(160)) }
            }
            if let count = prompt["promptCharacters"] as? Int, count >= 0 { saved["promptCharacters"] = count }
            safe["prompt"] = saved
        }
        return safe
    }
    let externalActivityByteLimit = 262_144
    func externalActivityIsoValid(_ value: String) -> String? {
        let trimmed = String(value.prefix(64))
        guard !trimmed.isEmpty else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if formatter.date(from: trimmed) != nil { return trimmed }
        formatter.formatOptions = [.withInternetDateTime]
        guard formatter.date(from: trimmed) != nil else { return nil }
        return trimmed
    }
    func externalActivityVersionIsOne(_ value: Any?) -> Bool {
        guard let version = value as? NSNumber else { return false }
        if CFGetTypeID(version) == CFBooleanGetTypeID() { return false }
        return version.intValue == 1 && version.doubleValue == 1
    }
    func directoryFdOwnedSafe(_ path: String, exactMode: mode_t?) -> Int32? {
        let dirFlags = O_RDONLY | O_DIRECTORY | O_NOFOLLOW
        let fd = open(path, dirFlags)
        guard fd >= 0 else { return nil }
        var status = stat()
        guard fstat(fd, &status) == 0 else { close(fd); return nil }
        guard (status.st_mode & S_IFMT) == S_IFDIR else { close(fd); return nil }
        guard status.st_uid == geteuid() else { close(fd); return nil }
        if let exactMode = exactMode {
            guard (status.st_mode & 0o777) == exactMode else { close(fd); return nil }
        } else if (status.st_mode & (S_IWGRP | S_IWOTH)) != 0 {
            close(fd)
            return nil
        }
        return fd
    }
    func externalActivityDirectoryFd(ledger: URL) -> Int32? {
        guard let ledgerFd = directoryFdOwnedSafe(ledger.path, exactMode: nil) else { return nil }
        let activityName = ".external-activity"
        let activityFd = openat(ledgerFd, activityName, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
        close(ledgerFd)
        guard activityFd >= 0 else { return nil }
        var status = stat()
        guard fstat(activityFd, &status) == 0 else { close(activityFd); return nil }
        guard (status.st_mode & S_IFMT) == S_IFDIR else { close(activityFd); return nil }
        guard status.st_uid == geteuid() else { close(activityFd); return nil }
        guard (status.st_mode & 0o777) == 0o700 else { close(activityFd); return nil }
        return activityFd
    }
    func readBoundedOwnerRegularFileAt(dirFd: Int32, name: String, limit: Int) -> Data? {
        let flags = O_RDONLY | O_NOFOLLOW | O_NONBLOCK
        let fd = openat(dirFd, name, flags)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        var status = stat()
        guard fstat(fd, &status) == 0 else { return nil }
        guard (status.st_mode & S_IFMT) == S_IFREG else { return nil }
        guard status.st_nlink == 1 else { return nil }
        guard (status.st_mode & 0o777) == 0o600 else { return nil }
        guard status.st_uid == geteuid() else { return nil }
        let size = status.st_size
        guard size >= 0, size <= off_t(limit) else { return nil }
        let cap = min(Int(size), limit) + 1
        var buffer = [UInt8](repeating: 0, count: cap)
        var total = 0
        let readLen: Int? = buffer.withUnsafeMutableBytes { raw in
            guard let base = raw.baseAddress?.assumingMemoryBound(to: UInt8.self) else { return nil }
            var accumulated = 0
            while accumulated < cap {
                let chunk = read(fd, base.advanced(by: accumulated), cap - accumulated)
                if chunk < 0 {
                    if errno == EAGAIN || errno == EWOULDBLOCK { break }
                    return nil
                }
                if chunk == 0 { break }
                accumulated += chunk
            }
            return accumulated
        }
        guard let readLen = readLen, readLen <= limit else { return nil }
        total = readLen
        return Data(buffer.prefix(total))
    }
    func externalActivitySnapshot(_ directory: URL?) -> [String:Any] {
        func receipt(connected: Bool, items: [[String: Any]] = []) -> [String: Any] {
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            return ["type": "externalActivity", "connected": connected, "items": items,
                    "readAt": formatter.string(from: Date())]
        }
        guard let directory = directory else { return receipt(connected: false) }
        guard let activityFd = externalActivityDirectoryFd(ledger: directory) else {
            return receipt(connected: false)
        }
        defer { close(activityFd) }
        guard let data = readBoundedOwnerRegularFileAt(dirFd: activityFd, name: "external-activity.json", limit: externalActivityByteLimit) else {
            return receipt(connected: false)
        }
        guard let document = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              externalActivityVersionIsOne(document["version"]),
              let observations = document["observations"] as? [Any] else {
            return receipt(connected: false)
        }
        let sources: Set<String> = ["sdk", "grok-bot"]
        let states: Set<String> = ["queued", "running", "completed", "failed", "cancelled"]
        var items: [[String: Any]] = []
        for raw in observations.prefix(32) {
            guard let entry = raw as? [String: Any],
                  let source = entry["source"] as? String, sources.contains(source),
                  let taskId = entry["taskId"] as? String, !taskId.isEmpty, taskId.count <= 200,
                  let label = entry["label"] as? String, !label.isEmpty, label.count <= 120,
                  let state = entry["state"] as? String, states.contains(state),
                  let observedAt = externalActivityIsoValid(entry["observedAt"] as? String ?? "") else { continue }
            var safe: [String: Any] = [
                "source": source,
                "taskId": String(taskId.prefix(200)),
                "label": String(label.prefix(120)),
                "state": state,
                "observedAt": observedAt,
            ]
            if let heartbeatRaw = entry["heartbeatAt"] as? String,
               let heartbeatAt = externalActivityIsoValid(heartbeatRaw) {
                safe["heartbeatAt"] = heartbeatAt
            }
            items.append(safe)
        }
        return receipt(connected: true, items: items)
    }
    func sendExternalActivityIfChanged(_ directory: URL?) {
        let snapshot = externalActivitySnapshot(directory)
        let connected = snapshot["connected"] as? Bool ?? false
        let items = snapshot["items"] ?? []
        let itemsKey: String
        if let data = try? JSONSerialization.data(withJSONObject: items, options: [.sortedKeys]),
           let encoded = String(data: data, encoding: .utf8) {
            itemsKey = encoded
        } else {
            itemsKey = "[]"
        }
        let fingerprint = (connected ? "1" : "0") + "\u{1f}" + itemsKey
        // An unchanged valid file can still prove a successful local read.
        // Use the monotonic clock for cadence only; readAt describes the actual
        // completed read. Changes (including loss) never wait for the cadence.
        let now = ProcessInfo.processInfo.systemUptime
        let due = connected && (lastExternalActivityEmission.map {
            now - $0 >= externalActivityReadReceiptInterval
        } ?? true)
        guard fingerprint != lastExternalActivityFingerprint || due else { return }
        lastExternalActivityFingerprint = fingerprint
        lastExternalActivityEmission = now
        send(snapshot)
    }
    func validSpireTime(_ value: String) -> Bool {
        guard !value.hasPrefix("0000"),
              let range = value.range(of:#"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|\+00:00)$"#, options:.regularExpression),
              range.lowerBound == value.startIndex, range.upperBound == value.endIndex else { return false }
        let wholeSecond = String(value.prefix(19)) + "Z"
        let formatter = ISO8601DateFormatter()
        guard let date = formatter.date(from:wholeSecond) else { return false }
        return formatter.string(from:date) == wholeSecond
    }
    func spireScope(for directory: URL?) -> String? {
        guard let root = projectRoot, let directory = directory else { return nil }
        let project = root.resolvingSymlinksInPath().standardizedFileURL.path
        let ledger = directory.resolvingSymlinksInPath().standardizedFileURL.path
        let digest = SHA256.hash(data:Data((project + "\0" + ledger).utf8))
        return digest.map { String(format:"%02x", Int($0)) }.joined()
    }
    func sendHealth(_ status: String, _ message: String, ready: Bool = true) {
        ledgerWritable = ready && status != "error"
        ledgerMessage = message
        let directory = stateDirectory
        var envelope: [String:Any] = ["type":"health", "bridgeReady":ready, "ledgerStatus":status, "message":message,
              "checkedAt":ISO8601DateFormatter().string(from:Date()), "hookHealth":hookHealth(directory)]
        if let scope = spireScope(for:directory) { envelope["spireScope"] = scope }
        send(envelope)
    }
    func sendState(_ state: [String:Any], ledgerFresh: Bool, spireScope: String?) {
        var envelope: [String:Any] = ["type":"state", "state":state, "ledgerFresh":ledgerFresh,
              "connectedAt":ISO8601DateFormatter().string(from:Date())]
        if let scope = spireScope { envelope["spireScope"] = scope }
        send(envelope)
    }
    func refresh(replayVerifiedState: Bool = false) {
        guard projectRoot != nil, let directory = stateDirectory else {
            sendHealth("error", "Project connection is missing.", ready:false)
            sendExternalActivityIfChanged(nil); return
        }
        defer { sendExternalActivityIfChanged(directory) }
        let file = directory.appendingPathComponent("state.json")
        let currentSpireScope = spireScope(for:directory)
        do {
            let data = try Data(contentsOf:file)
            if data != lastStateData || currentSpireScope != lastAcceptedSpireScope {
                guard let state = try JSONSerialization.jsonObject(with:data) as? [String:Any],
                      let nextRevision = state["revision"] as? Int, nextRevision >= 0,
                      state["tasks"] is [[String:Any]], state["missions"] is [[String:Any]],
                      state["requests"] is [[String:Any]] else {
                    sendHealth("error", "The local ledger has an invalid format. Showing the last readable state."); return
                }
                var nextRecordIDs: [String:Set<String>] = [:]
                for collection in ["tasks", "missions", "requests"] {
                    let records = state[collection] as! [[String:Any]]
                    let identifiers = records.compactMap { $0["id"] as? String }.filter { !$0.isEmpty }
                    guard identifiers.count == records.count, Set(identifiers).count == records.count else {
                        sendHealth("error", "The local ledger has invalid record identifiers. Showing the last accepted state."); return
                    }
                    nextRecordIDs[collection] = Set(identifiers)
                }
                if let accepted = lastAcceptedState {
                    guard nextRevision >= revision else {
                        sendHealth("error", "The local ledger moved backwards. Showing the last accepted state; goal changes are paused until recovery."); return
                    }
                    guard nextRevision != revision || NSDictionary(dictionary:accepted).isEqual(to:state) else {
                        sendHealth("error", "The local ledger changed without a new revision. Showing the last accepted state; goal changes are paused until recovery."); return
                    }
                    for collection in ["tasks", "missions", "requests"] {
                        guard (acceptedRecordIDs[collection] ?? []).isSubset(of:nextRecordIDs[collection] ?? []) else {
                            sendHealth("error", "The local ledger lost saved \(collection). Showing the last accepted state; goal changes are paused until recovery."); return
                        }
                    }
                }
                revision = nextRevision; lastStateData = data; sentEmptyState = false
                lastAcceptedState = state; acceptedRecordIDs = nextRecordIDs
                lastAcceptedSpireScope = currentSpireScope
                sendState(state, ledgerFresh:true, spireScope:currentSpireScope)
            } else if replayVerifiedState, let accepted = lastAcceptedState {
                // Current on-disk bytes exactly match the already accepted ledger.
                sendState(accepted, ledgerFresh:true, spireScope:currentSpireScope)
            }
            sendHealth("ready", "Local ledger connected.")
        } catch {
            let failure = error as NSError
            if failure.domain == NSCocoaErrorDomain && failure.code == NSFileReadNoSuchFileError {
                let initialized = [".ledger-initialized", ".ledger.sqlite3"].contains {
                    FileManager.default.fileExists(atPath:directory.appendingPathComponent($0).path)
                }
                let relocated = !verifying && projectRoot.map {
                    FileManager.default.fileExists(atPath:$0.appendingPathComponent(".sunless-location.json").path)
                } == true
                if initialized || relocated {
                    sendHealth("error", "The saved ledger snapshot is unavailable. Waiting for journal recovery; existing work has not been cleared."); return
                }
                if !sentEmptyState && lastStateData == nil {
                    revision = 0; sentEmptyState = true
                    send(["type":"state", "state":["version":1, "revision":0, "tasks":[], "missions":[], "events":[], "requests":[]]])
                }
                if lastStateData == nil {
                    sendHealth("empty", "Connected locally. Ready for a goal.")
                } else {
                    sendHealth("error", "The local ledger is missing. Showing the last readable state. Restore the ledger before changing goals.")
                }
            } else {
                sendHealth("error", "Could not read the local ledger. Showing the last readable state.")
            }
        }
    }
    func finishVerification(_ code: Int32, _ message: String) {
        guard !verificationFinished else { return }
        if (verifyingRuntime || (verifyingUI && ProcessInfo.processInfo.environment["SUNLESS_CAPTURE_UI"] == "1")) && code == 0 && !verificationCaptureStarted {
            verificationCaptureStarted = true
            web.takeSnapshot(with:nil) { image, error in
                if let image = image, let tiff = image.tiffRepresentation,
                   let bitmap = NSBitmapImageRep(data:tiff), let png = bitmap.representation(using:.png, properties:[:]),
                   let file = self.verificationStore?.appendingPathComponent("app-result.png") { try? png.write(to:file) }
                self.finishVerification(code, message)
            }
            return
        }
        verificationFinished = true
        runtime.stop()
        print(message); fflush(stdout)
        if ownsVerificationStore, let directory = verificationStore { try? FileManager.default.removeItem(at:directory) }
        exit(code)
    }
    func requestError(_ message: String, requestId: String?, submitOutcome: String? = nil, spireScope: String? = nil) {
        var response: [String:Any] = ["type":"error", "message":message]
        if let id = requestId { response["requestId"] = id }
        if let outcome = submitOutcome { response["submitOutcome"] = outcome }
        if let scope = spireScope { response["spireScope"] = scope }
        send(response)
        if verifyingInbox { finishVerification(1, "INBOX_ERROR: \(message)") }
    }
    func changeRequest(_ action: String, body: [String:Any], root: URL) {
        let requestId = body["id"] as? String
        let spireSubmit = action == "submitGoal"
        let beforeLaunch = spireSubmit ? "not-saved" : nil
        if spireSubmit {
            guard let token = requestId, token.utf8.count == 36,
                  token.range(of:"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", options:.regularExpression) != nil else {
                requestError("Invalid Spire save attempt. This request was not launched.", requestId:nil)
                return
            }
        }
        guard let directory = stateDirectory else { requestError("Project connection is missing.", requestId:requestId, submitOutcome:beforeLaunch); return }
        let submissionScope = spireScope(for:directory)
        if spireSubmit {
            guard let scope = submissionScope, (body["spireScope"] as? String) == scope else {
                requestError("The workspace changed; this request was not launched.", requestId:requestId, submitOutcome:beforeLaunch)
                return
            }
        }
        refresh()
        guard ledgerWritable else { requestError(ledgerMessage, requestId:requestId, submitOutcome:beforeLaunch, spireScope:submissionScope); return }
        var arguments = [root.appendingPathComponent("sunless-os/bridge/sunless.py").path, "--store", directory.path]
        let commands = ["submitGoal":"request-spire", "editGoal":"request-edit", "cancelGoal":"request-cancel", "retryGoal":"request-retry"]
        guard let command = commands[action] else { return }
        arguments.append(command)
        if action != "submitGoal" {
            guard let id = requestId, !id.isEmpty, id.count <= 200, !id.hasPrefix("-") else {
                requestError("Select a valid queued goal.", requestId:requestId); return
            }
            arguments.append(id)
        }
        if action == "submitGoal" || action == "editGoal" {
            let provider = body["provider"] as? String ?? "codex"
            guard let goal = body["goal"] as? String, let hubs = body["hubs"] as? [Int],
                  !goal.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty, goal.count <= 2000,
                  ["auto", "codex", "grok-build"].contains(provider), hubs.allSatisfy({ (1...5).contains($0) }),
                  action == "editGoal" || provider == "auto" || (provider == "codex" ? !hubs.isEmpty : hubs.isEmpty) else {
                requestError(provider == "grok-build" ? "Enter a prompt of up to 2,000 characters without workspaces." : "Enter a goal of up to 2,000 characters and choose a workspace.", requestId:requestId, submitOutcome:beforeLaunch, spireScope:submissionScope); return
            }
            arguments += ["--goal=" + goal, "--hubs=" + hubs.map(String.init).joined(separator:",")]
            if spireSubmit, let token = requestId, let scope = submissionScope {
                arguments += ["--provider", provider, "--attempt-token", token, "--workspace-scope", scope]
            }
        }
        let commandArguments = arguments
        DispatchQueue.global(qos:.userInitiated).async {
            let proc = Process(), output = Pipe(), errors = Pipe()
            proc.executableURL = URL(fileURLWithPath:"/usr/bin/python3")
            proc.arguments = commandArguments; proc.standardOutput = output; proc.standardError = errors
            do {
                try proc.run()
                let captured = BridgeProcessResult(), readers = DispatchGroup()
                readers.enter()
                DispatchQueue.global(qos:.userInitiated).async {
                    let data = output.fileHandleForReading.readDataToEndOfFile()
                    captured.lock.lock(); captured.output = data; captured.lock.unlock(); readers.leave()
                }
                readers.enter()
                DispatchQueue.global(qos:.userInitiated).async {
                    let data = errors.fileHandleForReading.readDataToEndOfFile()
                    captured.lock.lock(); captured.errors = data; captured.lock.unlock(); readers.leave()
                }
                let timeout = DispatchWorkItem {
                    guard proc.isRunning else { return }
                    captured.lock.lock(); captured.timedOut = true; captured.lock.unlock()
                    proc.terminate()
                    DispatchQueue.global(qos:.userInitiated).asyncAfter(deadline:.now()+1) {
                        if proc.isRunning { kill(proc.processIdentifier, SIGKILL) }
                    }
                }
                DispatchQueue.global(qos:.userInitiated).asyncAfter(deadline:.now()+10, execute:timeout)
                proc.waitUntilExit()
                timeout.cancel(); readers.wait()
                captured.lock.lock()
                let data = captured.output, errorData = captured.errors, timedOut = captured.timedOut
                captured.lock.unlock()
                let result = (try? JSONSerialization.jsonObject(with:data)) as? [String:Any]
                DispatchQueue.main.async {
                    if spireSubmit && self.spireScope(for:self.stateDirectory) != submissionScope {
                        // The origin transaction may have committed. Never ACK
                        // it into another workspace or hand it to its runtime.
                        self.refresh(replayVerifiedState:true)
                        return
                    }
                    if proc.terminationStatus != 0 || result == nil || timedOut {
                        if spireSubmit {
                            // Once the save process ran, the journal may already
                            // contain its transaction even when stdout was lost.
                            self.requestError("Save unconfirmed. Review saved goals in Command before sending again.", requestId:requestId, submitOutcome:"unconfirmed", spireScope:submissionScope)
                            self.refresh(replayVerifiedState:true)
                        } else if timedOut {
                            self.requestError("The local bridge timed out. Another process may hold the ledger lock. Try again when it finishes.", requestId:requestId)
                            self.refresh()
                        } else {
                            let reason = String(data:errorData, encoding:.utf8)?.trimmingCharacters(in:.whitespacesAndNewlines) ?? ""
                            self.requestError(reason.isEmpty ? "Could not save this goal. Check the project connection." : String(reason.prefix(500)), requestId:requestId)
                        }
                        return
                    }
                    guard let result = result else { return }
                    if spireSubmit {
                        guard result["intake"] as? String == "spire",
                              let stamp = result["spireAcceptance"] as? [String:String],
                              stamp["attemptToken"] == requestId, stamp["workspaceScope"] == submissionScope,
                              let acceptedAt = stamp["acceptedAt"], acceptedAt == result["createdAt"] as? String, self.validSpireTime(acceptedAt),
                              let savedID = result["id"] as? String, !savedID.isEmpty else {
                            self.requestError("Save unconfirmed. Review saved goals in Command.", requestId:requestId, submitOutcome:"unconfirmed", spireScope:submissionScope)
                            self.refresh(replayVerifiedState:true)
                            return
                        }
                        var submitted: [String:Any] = ["type":"submitted", "request":result]
                        if let id = requestId { submitted["requestId"] = id }
                        if let scope = submissionScope { submitted["spireScope"] = scope }
                        self.send(submitted)
                    }
                    else { self.send(["type":"requestChanged", "request":result, "action":action, "requestId":requestId!]) }
                    if (action == "submitGoal" || action == "retryGoal") && (!self.verifying || self.verifyingRuntime), let id = result["id"] as? String {
                        if !self.runtime.send(["action":"run", "id":id]) {
                            self.requestError(spireSubmit
                                ? "Goal saved. Runtime launch was not confirmed. Review the goal in Command."
                                : "Goal saved, but Sunless is disconnected. Reopen the app, then retry this goal.", requestId:id)
                        }
                    }
                    self.refresh()
                    if self.verifyingInbox {
                        self.web.evaluateJavaScript("JSON.stringify({message:document.querySelector('#delegateStatus')?.textContent,requests:window.SunlessBridge.lastState?.requests.length})") { value,error in
                            guard error == nil, let value = value as? String,
                                  let json = value.data(using:.utf8),
                                  let result = try? JSONSerialization.jsonObject(with:json) as? [String:Any],
                                  result["requests"] as? Int == 1 else {
                                self.finishVerification(1, "INBOX_ERROR: UI did not receive the queued goal: \(String(describing:error))"); return
                            }
                            self.finishVerification(0, "INBOX_RESULT: \(value)")
                        }
                    }
                }
            } catch {
                DispatchQueue.main.async {
                    if spireSubmit && self.spireScope(for:self.stateDirectory) != submissionScope {
                        self.refresh(replayVerifiedState:true)
                        return
                    }
                    self.requestError("Could not start the local bridge.", requestId:requestId, submitOutcome:beforeLaunch, spireScope:submissionScope)
                }
            }
        }
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let frame = message.frameInfo.request.url, frame.isFileURL,
              let resources = Bundle.main.resourceURL?.appendingPathComponent("web").standardizedFileURL,
              frame.standardizedFileURL.path.hasPrefix(resources.path + "/"),
              let body = message.body as? [String:Any], let action = body["action"] as? String,
              let root = projectRoot else { return }
        if action == "ready" {
            lastExternalActivityFingerprint = nil
            if let accepted = lastAcceptedState { sendState(accepted, ledgerFresh:false, spireScope:lastAcceptedSpireScope) }
            refresh(replayVerifiedState:true)
            send(runtimeStatus)
            for message in pendingApprovals.values { send(message) }
            return
        }
        if action == "respondApproval", let id = body["approvalId"] as? String,
           let decision = body["decision"] as? String, ["accept", "decline"].contains(decision), pendingApprovals[id] != nil {
            _ = runtime.send(["action":"approval", "approvalId":id, "decision":decision]); return
        }
        if action == "cancelRun", let id = body["id"] as? String, !id.isEmpty, id.count <= 200 {
            if !runtime.send(["action":"cancel", "id":id]) { requestError("Sunless is disconnected. Reopen the app to recover interrupted work.", requestId:id) }
            return
        }
        if action == "openResultLink", let value = body["url"] as? String,
           let url = resultExternalURL(value) {
            NSWorkspace.shared.open(url)
            return
        }
        if action == "openArtifact", let path = body["path"] as? String {
            let file = URL(fileURLWithPath:path).resolvingSymlinksInPath()
            let canonicalRoot = (executionRoot ?? root).resolvingSymlinksInPath()
            let allowed = ["md","txt","json","png","jpg","jpeg","pdf","html","css","js","swift","py"]
            if file.path.hasPrefix(canonicalRoot.path + "/"), allowed.contains(file.pathExtension.lowercased()), FileManager.default.fileExists(atPath:file.path) { NSWorkspace.shared.open(file) }
            return
        }
        if ["submitGoal", "editGoal", "cancelGoal", "retryGoal"].contains(action) { changeRequest(action, body:body, root:root) }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if verifyingInbox || verifyingUI || verifyingRuntime {
            if let path = ProcessInfo.processInfo.environment["SUNLESS_TEST_STORE"] {
                let directory = URL(fileURLWithPath:path).resolvingSymlinksInPath().standardizedFileURL
                guard directory.path.hasPrefix(isolatedTestPrefix) else {
                    finishVerification(1, "VERIFY_ERROR: SUNLESS_TEST_STORE must be an isolated /private/tmp/sunless-test- directory."); return
                }
                verificationStore = directory
            } else {
                verificationStore = URL(fileURLWithPath:"/private/tmp/sunless-test-\(UUID().uuidString)")
                ownsVerificationStore = true
            }
            do { try FileManager.default.createDirectory(at:verificationStore!, withIntermediateDirectories:true) }
            catch { finishVerification(1, "VERIFY_ERROR: Could not create isolated test store."); return }
            if verifyingRuntime, let work = executionRoot {
                do { try FileManager.default.createDirectory(at:work, withIntermediateDirectories:true) }
                catch { finishVerification(1, "RUNTIME_ERROR: Could not create isolated workspace."); return }
            }
            if verifyingInbox, FileManager.default.fileExists(atPath:verificationStore!.appendingPathComponent("state.json").path) {
                finishVerification(1, "INBOX_ERROR: Use a fresh test store without a seeded ledger."); return
            }
        }
        if verifying {
            DispatchQueue.main.asyncAfter(deadline:.now()+(verifyingRuntime ? 600 : 20)) { self.finishVerification(1, "VERIFY_TIMEOUT") }
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = verifying ? .nonPersistent() : .default()
        config.userContentController.add(self, name: "sunless")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1360, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Sunless OS"
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 800, height: 600)
        window.backgroundColor = NSColor(calibratedRed: 0.035, green: 0.082, blue: 0.106, alpha: 1)
        window.contentView = web
        window.center()
        let menu = NSMenu()
        let appItem = NSMenuItem()
        menu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Quit Sunless OS", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        let editItem = NSMenuItem()
        editItem.title = "Edit"
        menu.addItem(editItem)
        let edit = NSMenu(title: "Edit")
        for (title, action, key) in [("Undo", "undo:", "z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"), ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        editItem.submenu = edit
        NSApp.mainMenu = menu
        if let root = Bundle.main.resourceURL?.appendingPathComponent("web"), FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) {
            web.loadFileURL(root.appendingPathComponent("index.html"), allowingReadAccessTo: root)
        } else if verifying {
            finishVerification(1, "VERIFY_ERROR: Bundled web files are missing."); return
        }
        startRuntime()
        if verifying && !showVerificationWindow {
            // A visible WebKit surface can render in window order without taking keyboard focus.
            window.orderBack(nil)
        } else if !backgroundLaunch {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        lastExternalActivityFingerprint = nil
        refresh()
        send(runtimeStatus)
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            self.refresh()
            self.send(self.runtimeStatus)
        }
        if verifyingUI || verifyingRuntime {
            guard let path = ProcessInfo.processInfo.environment["SUNLESS_UI_TEST_SCRIPT"] else {
                finishVerification(1, "UI_ERROR: SUNLESS_UI_TEST_SCRIPT is required."); return
            }
            let scriptURL = URL(fileURLWithPath:path).resolvingSymlinksInPath().standardizedFileURL
            guard scriptURL.path.hasPrefix(isolatedTestPrefix),
                  let script = try? String(contentsOf:scriptURL, encoding:.utf8) else {
                finishVerification(1, "UI_ERROR: Test script must be readable under /private/tmp/sunless-test-."); return
            }
            web.callAsyncJavaScript(script, arguments:[:], in:nil, in:.page) { result in
                switch result {
                case .success(let value):
                    guard let report = value as? [String:Any], report["ok"] as? Bool == true,
                          let data = try? JSONSerialization.data(withJSONObject:report, options:[.sortedKeys]),
                          let json = String(data:data, encoding:.utf8) else {
                        self.finishVerification(1, "UI_ERROR: Test script must return {ok:true,...}; received \(value)"); return
                    }
                    self.finishVerification(0, "UI_RESULT: \(json)")
                case .failure(let error): self.finishVerification(1, "UI_ERROR: \(error)")
                }
            }
            return
        }
        if verifyingInbox {
            web.evaluateJavaScript("document.querySelector('#hub-0').dispatchEvent(new MouseEvent('click',{bubbles:true}));document.querySelector('[data-station]').dispatchEvent(new MouseEvent('click',{bubbles:true}));document.querySelector('#missionGoal').value='Native inbox verification';document.querySelector('#delegationForm').requestSubmit();") { _, error in
                if let error = error { self.finishVerification(1, "INBOX_ERROR: \(error)") }
            }
            return
        }
        guard CommandLine.arguments.contains("--verify") else { return }
        webView.evaluateJavaScript("JSON.stringify({title:document.title,hubs:document.querySelectorAll('.hub').length,shadows:document.querySelectorAll('.shadow').length,local:location.protocol==='file:',storage:localStorage.getItem('sunless-goals')!==null,bridge:!!window.SunlessBridge.lastState,realTasks:window.SunlessBridge.lastState?.tasks.length,automaticTasks:window.SunlessBridge.lastState?.tasks.filter(t=>t.source==='dot-hook').map(t=>({id:t.id,status:t.status,title:t.title,resultCaptures:t.resultCaptures?.map(r=>({sha256:r.sha256,characters:r.characters}))})),automaticMissions:window.SunlessBridge.lastState?.missions.filter(m=>m.source==='dot-hook').map(m=>({id:m.id,goal:m.goal,promptCaptures:m.promptCaptures?.map(p=>({sha256:p.sha256,legacy:p.legacy,text:p.legacy?p.text:undefined}))})),status:document.querySelector('#statusText').textContent})") { result, error in
            if let error = error { self.finishVerification(1, "VERIFY_ERROR: \(error)") }
            else if let result = result as? String, let data = result.data(using:.utf8),
                    let report = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
                    report["local"] as? Bool == true, report["hubs"] as? Int == 6,
                    report["shadows"] as? Int == 7, report["bridge"] as? Bool == true {
                self.finishVerification(0, "VERIFY_RESULT: \(result)")
            } else { self.finishVerification(1, "VERIFY_ERROR: Invalid rendered state: \(result ?? "missing")") }
        }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if verifying { finishVerification(1, "VERIFY_ERROR: \(error)") }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if verifying { finishVerification(1, "VERIFY_ERROR: \(error)") }
    }
    func applicationWillTerminate(_ notification: Notification) { runtime.stop() }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { verifying }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        guard !verifying else { return false }
        if !flag { window?.makeKeyAndOrderFront(nil) }
        return true
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url?.isFileURL == true ? .allow : .cancel)
    }
}
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(delegate.verifying && !delegate.showVerificationWindow ? .accessory : .regular)
app.run()
