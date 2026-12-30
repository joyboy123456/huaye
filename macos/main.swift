import AppKit
import WebKit

@MainActor
final class Huaye: NSObject, NSApplicationDelegate, NSMenuItemValidation {
    private let window = NSWindow(
        contentRect: NSRect(x: 0, y: 0, width: 1360, height: 860),
        styleMask: [.titled, .closable, .miniaturizable, .resizable],
        backing: .buffered, defer: false
    )
    private let switcher = NSSegmentedControl(
        labels: ["本机", "云端"], trackingMode: .selectOne, target: nil, action: nil
    )
    private let local = Workspace(url: Bundle.main.url(forResource: "huaye", withExtension: "html")!)
    private let cloud = Workspace(url: URL(string: "https://huaye.xmyin.com/")!)
    private var active: Workspace { switcher.selectedSegment == 1 ? cloud : local }

    func applicationDidFinishLaunching(_ notification: Notification) {
        installMenus()
        window.title = "画页"
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 800, height: 540)
        window.center()
        window.setFrameAutosaveName("Huaye")
        switcher.selectedSegment = 0
        switcher.target = self
        switcher.action = #selector(showWorkspace)
        switcher.setToolTip("离线编辑，自动保存在此 Mac", forSegment: 0)
        switcher.setToolTip("登录画页，访问云端画稿", forSegment: 1)
        switcher.sizeToFit()
        let accessory = NSTitlebarAccessoryViewController()
        accessory.layoutAttribute = .right
        accessory.view = switcher
        window.addTitlebarAccessoryViewController(accessory)
        showWorkspace()
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func showWorkspace() {
        window.contentView = active.view
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(active.view)
        active.loadIfNeeded()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { showWorkspace() }
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if window.attachedSheet != nil {
            window.makeKeyAndOrderFront(nil)
            return .terminateCancel
        }
        Task {
            // Check both editors, including a hidden workspace with a pending save.
            for workspace in [local, cloud] where workspace.view.url != nil {
                let script = "window.dispatchEvent(new Event('beforeunload', {cancelable:true}))"
                let canClose = try? await workspace.view.evaluateJavaScript(script) as? Bool
                if canClose == false {
                    switcher.selectedSegment = workspace === local ? 0 : 1
                    showWorkspace()
                    let alert = NSAlert()
                    alert.messageText = "画稿还没有保存完成"
                    alert.informativeText = "请等待保存完成，或导出画稿后再退出。"
                    alert.addButton(withTitle: "返回画布")
                    alert.addButton(withTitle: "放弃修改并退出").hasDestructiveAction = true
                    if alert.runModal() != .alertSecondButtonReturn {
                        sender.reply(toApplicationShouldTerminate: false)
                        return
                    }
                }
            }
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    private func installMenus() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let submenu = NSMenu(title: title)
            bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = submenu
            return submenu
        }
        let app = menu("画页")
        app.addItem(withTitle: "关于画页", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "隐藏画页", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "退出画页", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let file = menu("文件")
        for (title, key, command) in [
            ("新建画布…", "n", "new"), ("打开文件…", "o", "open"),
            ("我的画布…", "l", "library"), ("导出可编辑画布…", "e", "export"),
        ] {
            let item = file.addItem(withTitle: title, action: #selector(sendCommand(_:)), keyEquivalent: key)
            item.target = self
            item.representedObject = command
        }
        file.addItem(.separator())
        file.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

        let edit = menu("编辑")
        for (title, key, action) in [
            ("撤销", "z", "undo:"), ("重做", "Z", "redo:"), ("剪切", "x", "cut:"),
            ("复制", "c", "copy:"), ("粘贴", "v", "paste:"), ("全选", "a", "selectAll:"),
        ] {
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        let windows = menu("窗口")
        windows.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        NSApp.windowsMenu = windows
        NSApp.mainMenu = bar
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        active === local && window.isKeyWindow && !local.view.isLoading
    }

    @objc private func sendCommand(_ item: NSMenuItem) {
        guard active === local, let command = item.representedObject as? String else { return }
        local.view.evaluateJavaScript("window.dispatchEvent(new CustomEvent('huaye-menu',{detail:'\(command)'}))")
    }
}

let application = NSApplication.shared
let delegate = Huaye()
application.setActivationPolicy(.regular)
application.delegate = delegate
application.run()
