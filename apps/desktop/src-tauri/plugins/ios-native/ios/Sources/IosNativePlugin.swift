import Tauri
import UIKit
import UserNotifications
import WebKit

struct Reminder: Decodable {
  let id: Int
  let title: String
  let body: String
  /// Milliseconds since 1970
  let at: Double
}

struct SyncRemindersArgs: Decodable {
  let reminders: [Reminder]
}

struct NotifyArgs: Decodable {
  let title: String
  let body: String
}

struct ShareArgs: Decodable {
  let path: String
}

private func reminderContent(title: String, body: String) -> UNNotificationContent {
  let content = UNMutableNotificationContent()
  content.title = title
  content.body = body
  content.sound = .default
  return content
}

private func reminderTrigger(at milliseconds: Double) -> UNNotificationTrigger {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(secondsFromGMT: 0)!
  let date = Date(timeIntervalSince1970: milliseconds / 1000)
  var components = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
  components.calendar = calendar
  components.timeZone = calendar.timeZone
  return UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
}

class IosNativePlugin: Plugin, UNUserNotificationCenterDelegate {
  private let center = UNUserNotificationCenter.current()
  private var keyboardAvoidance: KeyboardAvoidance?

  override init() {
    super.init()
    center.delegate = self
  }

  @objc public override func load(webview: WKWebView) {
    webview.allowsBackForwardNavigationGestures = true
    paintSystemBackground(behind: webview)
    keyboardAvoidance = KeyboardAvoidance(webview: webview)
  }

  // Without this, the web view flashes white before the first paint in dark mode.
  private func paintSystemBackground(behind webview: WKWebView) {
    webview.isOpaque = false
    webview.backgroundColor = .systemBackground
    webview.scrollView.backgroundColor = .systemBackground
  }

  @objc public override func checkPermissions(_ invoke: Invoke) {
    center.getNotificationSettings { settings in
      let state: String
      switch settings.authorizationStatus {
      case .authorized, .provisional, .ephemeral:
        state = "granted"
      case .denied:
        state = "denied"
      default:
        state = "prompt"
      }
      invoke.resolve(["notifications": state])
    }
  }

  @objc public override func requestPermissions(_ invoke: Invoke) {
    center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, error in
      if let error = error {
        invoke.reject(error.localizedDescription)
      } else {
        invoke.resolve(["notifications": granted ? "granted" : "denied"])
      }
    }
  }

  @objc public func syncReminders(_ invoke: Invoke) async throws {
    let reminders = try invoke.parseArgs(SyncRemindersArgs.self).reminders
    let wanted = Set(reminders.map { String($0.id) })
    let pending = await center.pendingNotificationRequests().map { $0.identifier }
    center.removePendingNotificationRequests(withIdentifiers: pending.filter { !wanted.contains($0) })
    for reminder in reminders {
      // Adding a request replaces the pending one with the same identifier.
      try await center.add(
        UNNotificationRequest(
          identifier: String(reminder.id),
          content: reminderContent(title: reminder.title, body: reminder.body),
          trigger: reminderTrigger(at: reminder.at)))
    }
    invoke.resolve()
  }

  @objc public func notify(_ invoke: Invoke) async throws {
    let args = try invoke.parseArgs(NotifyArgs.self)
    try await center.add(
      UNNotificationRequest(
        identifier: UUID().uuidString,
        content: reminderContent(title: args.title, body: args.body),
        trigger: nil))
    invoke.resolve()
  }

  @objc public func tapFeedback(_ invoke: Invoke) {
    DispatchQueue.main.async {
      UIImpactFeedbackGenerator(style: .light).impactOccurred()
      invoke.resolve()
    }
  }

  @objc public func presentShareSheet(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ShareArgs.self)
    DispatchQueue.main.async {
      guard let presenter = self.manager.viewController else {
        invoke.reject("No view controller to present the share sheet")
        return
      }
      let sheet = UIActivityViewController(
        activityItems: [URL(fileURLWithPath: args.path)], applicationActivities: nil)
      sheet.completionWithItemsHandler = { activity, completed, _, error in
        if let error = error {
          invoke.reject(error.localizedDescription)
          return
        }
        // Cancelling one activity goes back to the sheet: only its dismissal ends the share.
        if completed || activity == nil { invoke.resolve(["completed": completed]) }
      }
      // An iPad refuses to present the sheet without an anchor.
      if let popover = sheet.popoverPresentationController {
        popover.sourceView = presenter.view
        popover.sourceRect = CGRect(
          x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
        popover.permittedArrowDirections = []
      }
      presenter.present(sheet, animated: true)
    }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .list, .sound])
  }
}

@_cdecl("init_plugin_ios_native")
public func initPlugin() -> Plugin {
  return IosNativePlugin()
}
