import UIKit
import WebKit

/// Shrinks the web view above the keyboard, as Android and `interactive-widget=resizes-content` do.
/// WebKit ignores that setting and slides the page instead, which hides sheets anchored to the bottom.
class KeyboardAvoidance: NSObject {
  private weak var webview: WKWebView?

  init(webview: WKWebView) {
    self.webview = webview
    super.init()
    let notifications = NotificationCenter.default
    for name in [
      UIResponder.keyboardWillShowNotification,
      UIResponder.keyboardWillHideNotification,
      UIResponder.keyboardWillChangeFrameNotification,
      UIResponder.keyboardDidChangeFrameNotification,
    ] {
      notifications.removeObserver(webview, name: name, object: nil)
    }
    notifications.addObserver(
      self, selector: #selector(keyboardWillMove),
      name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
  }

  @objc private func keyboardWillMove(_ notification: Notification) {
    guard let webview = webview, let container = webview.superview, let screen = container.window?.screen,
      let end = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
    else { return }
    let keyboard = container.convert(end, from: screen.coordinateSpace)
    container.backgroundColor = .systemBackground
    webview.frame = area(of: container.bounds, above: keyboard)
  }

  private func area(of bounds: CGRect, above keyboard: CGRect) -> CGRect {
    // A floating iPad keyboard does not reach the bottom and covers the page instead.
    let docked = keyboard.maxY >= bounds.maxY - 1
    let overlap = docked ? max(0, bounds.maxY - keyboard.minY) : 0
    return CGRect(
      x: bounds.minX, y: bounds.minY, width: bounds.width, height: bounds.height - overlap)
  }
}
