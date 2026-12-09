import Cocoa
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var splashView: NSView!
    private var splashIconView: NSImageView?
    private var splashTitleLabel: NSTextField!
    private var statusLabel: NSTextField!
    private var spinner: NSProgressIndicator!
    private var aboutMenuItem: NSMenuItem?
    private var hideMenuItem: NSMenuItem?
    private var quitMenuItem: NSMenuItem?
    private var currentAppName = "Blinko Workbench"

    private var backendProcess: Process?
    private var stdoutPipe: Pipe?
    private var stderrPipe: Pipe?
    private var stdinKeepAlivePipe: Pipe?
    private var stdoutBuffer = ""
    private var appURL: URL?
    private var hasShownFatal = false
    private var isShuttingDown = false
    private var pendingDownloadDestinations: [ObjectIdentifier: URL] = [:]
    private var sigTermSource: DispatchSourceSignal?
    private var sigIntSource: DispatchSourceSignal?

    private lazy var dataRootURL: URL = {
        if let override = ProcessInfo.processInfo.environment["BLINKO_DATA_DIR"], !override.isEmpty {
            return URL(fileURLWithPath: override)
        }
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        return appSupport.appendingPathComponent("BlinkoWorkbench", isDirectory: true)
    }()

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let bundleId = Bundle.main.bundleIdentifier {
            let others = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).filter {
                $0.processIdentifier != ProcessInfo.processInfo.processIdentifier
            }
            if let existing = others.first {
                existing.activate(options: [.activateAllWindows, .activateIgnoringOtherApps])
                NSApp.terminate(nil)
                return
            }
        }

        setupSignalHandlers()
        loadInitialBranding()
        setupMainMenu()
        setupWindow()
        startEmbeddedRuntime()
        NSApp.activate(ignoringOtherApps: true)
    }

    private func loadInitialBranding() {
        if let bundleName = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String,
           !bundleName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            currentAppName = bundleName
        }

        let brandingDir = dataRootURL.appendingPathComponent("branding", isDirectory: true)
        let brandingJson = brandingDir.appendingPathComponent("branding.json")
        if let data = try? Data(contentsOf: brandingJson),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            if let savedName = json["appName"] as? String,
               !savedName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                currentAppName = savedName
            }
            if let logoPath = json["logoFilePath"] as? String,
               !logoPath.isEmpty,
               let img = NSImage(contentsOfFile: logoPath) {
                NSApp.applicationIconImage = img
            }
        } else {
            let fallbackPng = brandingDir.appendingPathComponent("logo.png")
            if let img = NSImage(contentsOfFile: fallbackPng.path) {
                NSApp.applicationIconImage = img
            }
        }
    }

    private func updateMenuBarBranding(_ appName: String) {
        aboutMenuItem?.title = "关于 \(appName)"
        hideMenuItem?.title = "隐藏 \(appName)"
        quitMenuItem?.title = "退出 \(appName)"
    }

    private func setupSignalHandlers() {
        signal(SIGTERM, SIG_IGN)
        signal(SIGINT, SIG_IGN)

        let termSrc = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        termSrc.setEventHandler {
            NSApp.terminate(nil)
        }
        termSrc.resume()
        sigTermSource = termSrc

        let intSrc = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
        intSrc.setEventHandler {
            NSApp.terminate(nil)
        }
        intSrc.resume()
        sigIntSource = intSrc
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        stopEmbeddedRuntimeSynchronously()
        return .terminateNow
    }

    func applicationWillTerminate(_ notification: Notification) {
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "blinkoBranding")
        stopEmbeddedRuntimeSynchronously()
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // App Menu
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        aboutMenuItem = appMenu.addItem(withTitle: "关于 \(currentAppName)", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "打开数据目录", action: #selector(openDataFolder), keyEquivalent: "")
        appMenu.addItem(withTitle: "查看运行日志", action: #selector(openLogsFolder), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        hideMenuItem = appMenu.addItem(withTitle: "隐藏 \(currentAppName)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "隐藏其他应用", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "显示全部", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        quitMenuItem = appMenu.addItem(withTitle: "退出 \(currentAppName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        // Edit Menu (ensures Copy/Paste/Cut/Undo/SelectAll work inside WKWebView)
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        // View Menu
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "显示")
        viewMenu.addItem(withTitle: "刷新页面", action: #selector(reloadPage), keyEquivalent: "r")
        viewMenu.addItem(withTitle: "返回上一页", action: #selector(goBackPage), keyEquivalent: "[")
        viewMenu.addItem(withTitle: "前进下一页", action: #selector(goForwardPage), keyEquivalent: "]")
        viewMenu.addItem(NSMenuItem.separator())
        viewMenu.addItem(withTitle: "实际大小", action: #selector(resetZoom), keyEquivalent: "0")
        viewMenu.addItem(withTitle: "放大", action: #selector(zoomIn), keyEquivalent: "=")
        viewMenu.addItem(withTitle: "缩小", action: #selector(zoomOut), keyEquivalent: "-")
        viewMenuItem.submenu = viewMenu

        // Window Menu
        let winMenuItem = NSMenuItem()
        mainMenu.addItem(winMenuItem)
        let winMenu = NSMenu(title: "窗口")
        winMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        winMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        winMenu.addItem(NSMenuItem.separator())
        winMenu.addItem(withTitle: "前置全部窗口", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        winMenuItem.submenu = winMenu

        NSApp.mainMenu = mainMenu
        NSApp.windowsMenu = winMenu
    }

    private func setupWindow() {
        let initialRect = NSRect(x: 0, y: 0, width: 1360, height: 860)
        window = NSWindow(
            contentRect: initialRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = currentAppName
        window.minSize = NSSize(width: 800, height: 540)
        window.center()
        window.setFrameAutosaveName("BlinkoWorkbenchMainWindow")
        window.delegate = self

        let container = NSView(frame: initialRect)
        container.autoresizingMask = [.width, .height]
        window.contentView = container

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.userContentController.add(self, name: "blinkoBranding")

        webView = WKWebView(frame: container.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.isHidden = true
        container.addSubview(webView)

        splashView = NSView(frame: container.bounds)
        splashView.autoresizingMask = [.width, .height]
        splashView.wantsLayer = true

        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false

        if let appIcon = NSApp.applicationIconImage {
            let iconView = NSImageView(image: appIcon)
            iconView.translatesAutoresizingMaskIntoConstraints = false
            iconView.widthAnchor.constraint(equalToConstant: 84).isActive = true
            iconView.heightAnchor.constraint(equalToConstant: 84).isActive = true
            stack.addArrangedSubview(iconView)
            splashIconView = iconView
        }

        let titleLbl = NSTextField(labelWithString: currentAppName)
        titleLbl.font = NSFont.systemFont(ofSize: 22, weight: .bold)
        stack.addArrangedSubview(titleLbl)
        splashTitleLabel = titleLbl

        spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.controlSize = .regular
        spinner.startAnimation(nil)
        stack.addArrangedSubview(spinner)

        statusLabel = NSTextField(labelWithString: "正在启动本地工作台与内置数据库（首次初始化约需几秒）...")
        statusLabel.font = NSFont.systemFont(ofSize: 13)
        statusLabel.textColor = .secondaryLabelColor
        stack.addArrangedSubview(statusLabel)

        splashView.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: splashView.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: splashView.centerYAnchor),
        ])
        container.addSubview(splashView)

        window.makeKeyAndOrderFront(nil)
    }

    private func startEmbeddedRuntime() {
        guard let resourceDir = Bundle.main.resourceURL else {
            showFatalError("找不到应用资源目录 (Contents/Resources)")
            return
        }
        let runtimeDir = resourceDir.appendingPathComponent("runtime", isDirectory: true)
        let bunBin = runtimeDir.appendingPathComponent("bin/bun")
        let bootstrapJs = runtimeDir.appendingPathComponent("dist/bootstrap.js")

        guard FileManager.default.isExecutableFile(atPath: bunBin.path),
              FileManager.default.fileExists(atPath: bootstrapJs.path) else {
            showFatalError("应用内核文件不完整，请重新从安装包拖入「应用程序」安装。\n路径: \(runtimeDir.path)")
            return
        }

        try? FileManager.default.createDirectory(at: dataRootURL, withIntermediateDirectories: true)

        let proc = Process()
        proc.executableURL = bunBin
        proc.arguments = [bootstrapJs.path]

        var env = ProcessInfo.processInfo.environment
        env["BLINKO_RUNTIME_DIR"] = runtimeDir.path
        env["BLINKO_DATA_DIR"] = dataRootURL.path
        env["BLINKO_APP_BUNDLE_PATH"] = Bundle.main.bundlePath
        env["BLINKO_PARENT_PID"] = String(ProcessInfo.processInfo.processIdentifier)
        env["BLINKO_WATCH_STDIN"] = "1"
        proc.environment = env

        let outPipe = Pipe()
        let errPipe = Pipe()
        let inPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe
        proc.standardInput = inPipe

        stdoutPipe = outPipe
        stderrPipe = errPipe
        stdinKeepAlivePipe = inPipe
        backendProcess = proc

        outPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async {
                self?.handleBootstrapOutput(chunk)
            }
        }

        proc.terminationHandler = { [weak self] terminated in
            DispatchQueue.main.async {
                guard let self = self, !self.isShuttingDown else { return }
                if self.appURL == nil && !self.hasShownFatal {
                    self.showFatalError("本地服务异常退出（退出码 \(terminated.terminationStatus)）。可打开日志目录排查：\(self.dataRootURL.appendingPathComponent("logs").path)")
                }
            }
        }

        do {
            try proc.run()
        } catch {
            showFatalError("无法启动内置运行环境：\(error.localizedDescription)")
        }
    }

    private func handleBootstrapOutput(_ chunk: String) {
        stdoutBuffer.append(chunk)
        while let newlineRange = stdoutBuffer.range(of: "\n") {
            let line = String(stdoutBuffer[..<newlineRange.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
            stdoutBuffer.removeSubrange(stdoutBuffer.startIndex..<newlineRange.upperBound)

            if line.hasPrefix("BLINKO_READY ") {
                let rawUrl = String(line.dropFirst("BLINKO_READY ".count)).trimmingCharacters(in: .whitespaces)
                if let url = URL(string: rawUrl) {
                    appURL = url
                    webView.load(URLRequest(url: url))
                    webView.isHidden = false
                    splashView.isHidden = true
                    spinner.stopAnimation(nil)
                }
            } else if line.hasPrefix("BLINKO_ERROR ") {
                let errMsg = String(line.dropFirst("BLINKO_ERROR ".count))
                showFatalError("启动工作台服务失败：\n\(errMsg)")
            }
        }
    }

    private func stopEmbeddedRuntimeSynchronously() {
        guard !isShuttingDown else { return }
        isShuttingDown = true

        stdoutPipe?.fileHandleForReading.readabilityHandler = nil
        stderrPipe?.fileHandleForReading.readabilityHandler = nil

        if let proc = backendProcess, proc.isRunning {
            proc.terminate() // sends SIGTERM so bootstrap shuts down Node server + pg_ctl stop -m fast
            let deadline = Date().addingTimeInterval(6.0)
            while proc.isRunning && Date() < deadline {
                Thread.sleep(forTimeInterval: 0.05)
            }
            if proc.isRunning {
                kill(proc.processIdentifier, SIGKILL)
            }
        }
        try? stdinKeepAlivePipe?.fileHandleForWriting.close()
        backendProcess = nil
    }

    private func showFatalError(_ message: String) {
        hasShownFatal = true
        spinner.stopAnimation(nil)
        statusLabel.stringValue = "启动失败"
        let alert = NSAlert()
        alert.messageText = "Blinko Workbench 启动遇到问题"
        alert.informativeText = message
        alert.alertStyle = .critical
        alert.addButton(withTitle: "打开日志目录")
        alert.addButton(withTitle: "退出")
        let resp = alert.runModal()
        if resp == .alertFirstButtonReturn {
            openLogsFolder()
        }
        NSApp.terminate(nil)
    }

    // MARK: - Menu Actions
    @objc private func reloadPage() {
        webView.reload()
    }

    @objc private func goBackPage() {
        if webView.canGoBack { webView.goBack() }
    }

    @objc private func goForwardPage() {
        if webView.canGoForward { webView.goForward() }
    }

    @objc private func resetZoom() {
        webView.pageZoom = 1.0
    }

    @objc private func zoomIn() {
        webView.pageZoom = min(webView.pageZoom + 0.1, 2.0)
    }

    @objc private func zoomOut() {
        webView.pageZoom = max(webView.pageZoom - 0.1, 0.6)
    }

    @objc private func openDataFolder() {
        try? FileManager.default.createDirectory(at: dataRootURL, withIntermediateDirectories: true)
        NSWorkspace.shared.activateFileViewerSelecting([dataRootURL])
    }

    @objc private func openLogsFolder() {
        let logsURL = dataRootURL.appendingPathComponent("logs", isDirectory: true)
        try? FileManager.default.createDirectory(at: logsURL, withIntermediateDirectories: true)
        NSWorkspace.shared.activateFileViewerSelecting([logsURL])
    }

    // MARK: - WKUIDelegate (file uploads, target=_blank links, JS dialogs)
    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url {
            if let appHost = appURL?.host, let appPort = appURL?.port,
               url.host == appHost, url.port == appPort {
                webView.load(URLRequest(url: url))
            } else {
                NSWorkspace.shared.open(url)
            }
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "Blinko Workbench"
        alert.informativeText = message
        alert.addButton(withTitle: "确定")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "请确认"
        alert.informativeText = message
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn)
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = prompt
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        let input = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        input.stringValue = defaultText ?? ""
        alert.accessoryView = input
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn ? input.stringValue : nil)
        }
    }

    // MARK: - WKNavigationDelegate & WKDownloadDelegate (exports / downloads)
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        preferences: WKWebpagePreferences,
        decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void
    ) {
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download, preferences)
            return
        }
        if let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased() {
            if scheme != "http" && scheme != "https" && scheme != "about" && scheme != "blob" && scheme != "data" {
                NSWorkspace.shared.open(url)
                decisionHandler(.cancel, preferences)
                return
            }
            if (scheme == "http" || scheme == "https"),
               let appHost = appURL?.host, let appPort = appURL?.port,
               (url.host != appHost || url.port != appPort) {
                if navigationAction.navigationType == .linkActivated {
                    NSWorkspace.shared.open(url)
                    decisionHandler(.cancel, preferences)
                    return
                }
            }
        }
        decisionHandler(.allow, preferences)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        if !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let savePanel = NSSavePanel()
        savePanel.nameFieldStringValue = suggestedFilename.isEmpty ? "export" : suggestedFilename
        savePanel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        savePanel.beginSheetModal(for: window) { [weak self] result in
            if result == .OK, let dest = savePanel.url {
                try? FileManager.default.removeItem(at: dest)
                self?.pendingDownloadDestinations[ObjectIdentifier(download)] = dest
                completionHandler(dest)
            } else {
                completionHandler(nil)
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "blinkoBranding",
              let body = message.body as? [String: Any] else { return }

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            if let nextName = (body["appName"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
               !nextName.isEmpty {
                self.currentAppName = nextName
                self.window.title = nextName
                self.splashTitleLabel?.stringValue = nextName
                self.updateMenuBarBranding(nextName)
            }

            let isDefault = (body["isDefaultLogo"] as? Bool) ?? false
            if isDefault {
                if let url = Bundle.main.url(forResource: "default-icon", withExtension: "icns")
                    ?? Bundle.main.url(forResource: "icon", withExtension: "icns"),
                   let orig = NSImage(contentsOf: url) {
                    NSApp.applicationIconImage = orig
                    self.splashIconView?.image = orig
                }
            } else if let b64 = body["logoBase64"] as? String,
                      !b64.isEmpty,
                      let imgData = Data(base64Encoded: b64),
                      let img = NSImage(data: imgData) {
                NSApp.applicationIconImage = img
                self.splashIconView?.image = img
            }

            NSWorkspace.shared.noteFileSystemChanged(Bundle.main.bundlePath)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        let key = ObjectIdentifier(download)
        if let dest = pendingDownloadDestinations.removeValue(forKey: key) {
            NSWorkspace.shared.activateFileViewerSelecting([dest])
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
