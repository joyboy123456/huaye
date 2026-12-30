import AppKit
import WebKit

@MainActor
final class Workspace: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let view = WKWebView()
    private let home: URL
    private var downloads: [WKDownload: (temporary: URL, destination: URL)] = [:]

    init(url: URL) {
        home = url
        super.init()
        view.navigationDelegate = self
        view.uiDelegate = self
        view.underPageBackgroundColor = .windowBackgroundColor
    }

    func loadIfNeeded() {
        guard view.url == nil, !view.isLoading else { return }
        if home.isFileURL {
            view.loadFileURL(home, allowingReadAccessTo: home)
        } else {
            view.load(URLRequest(url: home))
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        let internalPage = home.isFileURL
            ? url.isFileURL && url.path == home.path
            : url.scheme == "https" && url.host == home.host && (url.port ?? 443) == 443
        if action.shouldPerformDownload && (url.scheme == "blob" || internalPage) {
            decisionHandler(.download)
        } else if internalPage && action.targetFrame != nil {
            decisionHandler(.allow)
        } else {
            if ["https", "http"].contains(url.scheme),
               action.navigationType == .linkActivated || action.targetFrame == nil {
                NSWorkspace.shared.open(url)
            }
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void) {
        let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")
        decisionHandler(!response.canShowMIMEType || disposition?.lowercased().hasPrefix("attachment") == true
                        ? .download : .allow)
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        guard let window = view.window else { return completionHandler(nil) }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping @MainActor @Sendable (URL?) -> Void) {
        guard let window = view.window else { return completionHandler(nil) }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let destination = panel.url else { return completionHandler(nil) }
            // WebKit requires a new path. Only replace an existing export after a complete download.
            let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            self.downloads[download] = (temporary, destination)
            completionHandler(temporary)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: download) else { return }
        defer { try? FileManager.default.removeItem(at: file.temporary) }
        do {
            let data = try Data(contentsOf: file.temporary, options: .mappedIfSafe)
            try data.write(to: file.destination, options: .atomic)
        } catch {
            NSApp.presentError(error)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = downloads.removeValue(forKey: download) {
            try? FileManager.default.removeItem(at: file.temporary)
            NSApp.presentError(error)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showError(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showError(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    private func showError(_ error: Error) {
        let failure = error as NSError
        guard failure.code != NSURLErrorCancelled, failure.domain != "WebKitErrorDomain" || failure.code != 102,
              let window = view.window else { return }
        let alert = NSAlert()
        alert.messageText = home.isFileURL ? "无法打开本机画布" : "无法连接到画页云端"
        alert.informativeText = error.localizedDescription
        alert.addButton(withTitle: "重试")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { result in
            if result == .alertFirstButtonReturn {
                if self.view.url == nil { self.loadIfNeeded() } else { self.view.reload() }
            }
        }
    }
}
