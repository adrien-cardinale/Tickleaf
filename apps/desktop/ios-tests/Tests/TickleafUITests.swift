import XCTest

/// XCTest runs the tests in alphabetical order, and each one starts from the account the previous ones left.
final class TickleafUITests: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "ch.tickleaf.app")
  private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  override func setUp() {
    continueAfterFailure = false
    app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
  }

  override func tearDown() {
    if testRun?.hasSucceeded == false { capture("failure-\(name.filter(\.isLetter))") }
  }

  func test1FollowsTheSystemLanguage() {
    app.launchArguments = ["-AppleLanguages", "(fr)", "-AppleLocale", "fr_CH"]
    app.launch()
    expect(element("Commencer avec Tickleaf"), timeout: 60)
    capture("1-welcome-fr")
  }

  func test2CreatesAnAccount() {
    launchOnToday()
    capture("2-today")
    let menu = element("Open menu")
    let statusBar = springboard.statusBars.firstMatch.frame
    let top = (menu.exists ? menu : todayLink).frame
    XCTAssertGreaterThanOrEqual(top.minY, statusBar.maxY, "The status bar covers the top of the page")
  }

  func test3AddsATaskAboveTheKeyboard() {
    launchOnToday()
    openQuickAdd()
    capture("3-quick-add")
    XCTAssertLessThanOrEqual(
      quickAddField.frame.maxY, app.keyboards.firstMatch.frame.minY, "The keyboard hides the quick add field")
    quickAddField.typeText("Read a chapter\n")
    expect(taskRow("Read a chapter"))
  }

  func test4RingsAReminderWithTheAppClosed() {
    launchOnToday()
    let firstTry = !taskRow("Water the plants").exists
    let taskTitle = firstTry ? "Water the plants" : "Water the plants again"
    openQuickAdd()
    let due = Date().addingTimeInterval(4 * 60)
    quickAddField.typeText("\(taskTitle) \(clockTime(due))\n")
    closeQuickAdd()
    taskRow(taskTitle).tap()
    tap("Reminder")
    tap("At the due time")
    let allow = springboard.buttons["Allow"]
    if allow.waitForExistence(timeout: 20) {
      capture("4-notification-permission")
      allow.tap()
    }
    expect(choice("At the due time"))
    capture("4-task-detail")

    XCUIDevice.shared.press(.home)
    sleep(2)
    app.terminate()
    let notification = deliveredReminder(of: taskTitle, due: due)
    capture("4-reminder")
    notification.tap()
    XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
    expect(taskRow(taskTitle), timeout: 30)
    capture("4-opened-from-reminder")
  }

  func test5AsksBeforeOpeningAPairingLink() {
    let link = URL(string: "tickleaf://link?v=1&k=TEST")!
    launchOnToday()
    app.open(link)
    expect(element("Open this account on this device?"))
    capture("5-pairing-link")
    tap("Cancel")
    app.terminate()
    app.open(link)
    expect(element("Open this account on this device?"), timeout: 60)
  }

  func test6ExportsThroughTheShareSheet() {
    launchOnToday()
    if element("More").exists { tap("More") }
    tap("Settings")
    expect(element("Export as CSV"))
    capture("6-settings")
    tap("Export as CSV")
    expect(app.otherElements["ActivityListView"].firstMatch, timeout: 30)
    capture("6-share-sheet")
  }

  func test7RotatesOnIPad() throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPhone stays in portrait")
    launchOnToday()
    XCUIDevice.shared.orientation = .landscapeLeft
    sleep(2)
    capture("7-landscape")
    XCUIDevice.shared.orientation = .portrait
  }

  private var quickAddField: XCUIElement { app.textFields["Add a task"].firstMatch }

  /// The link also reads out how many tasks are due.
  private var todayLink: XCUIElement {
    app.links.matching(NSPredicate(format: "label BEGINSWITH %@", "Today")).firstMatch
  }

  private func element(_ label: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
  }

  /// The closed list is read out with its field name as the label and the choice as the value.
  private func choice(_ value: String) -> XCUIElement {
    app.descendants(matching: .any)
      .matching(NSPredicate(format: "label == %@ OR value == %@", value, value)).firstMatch
  }

  private func taskRow(_ title: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", title)).firstMatch
  }

  private func expect(_ element: XCUIElement, timeout: TimeInterval = 15, line: UInt = #line) {
    XCTAssertTrue(element.waitForExistence(timeout: timeout), "Missing: \(element)", line: line)
  }

  private func tap(_ label: String, line: UInt = #line) {
    let target = element(label)
    expect(target, timeout: 60, line: line)
    for _ in 0..<5 where !target.isHittable { app.swipeUp() }
    target.tap()
  }

  /// Creates the account when a test before this one did not get that far.
  private func launchOnToday() {
    app.launch()
    let startUsing = element("Start using Tickleaf")
    let start = Date()
    while !todayLink.exists && !startUsing.exists && Date().timeIntervalSince(start) < 60 { sleep(1) }
    if startUsing.exists {
      startUsing.tap()
      tap("I wrote down my key")
      tap("Continue")
    }
    expect(todayLink, timeout: 60)
  }

  /// A banner only stays a few seconds, which a slow runner can miss: the notification center keeps it.
  private func deliveredReminder(of taskTitle: String, due: Date) -> XCUIElement {
    let predicate = NSPredicate(format: "label CONTAINS %@", taskTitle)
    let notification = springboard.descendants(matching: .any).matching(predicate).firstMatch
    if notification.waitForExistence(timeout: max(0, due.timeIntervalSinceNow) + 15) { return notification }
    let top = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0))
    top.press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.8)))
    expect(notification)
    return notification
  }

  /// iPhone shows the field in a sheet, iPad at the top of the page.
  private func openQuickAdd() {
    if !quickAddField.waitForExistence(timeout: 3) { tap("Add a task") }
    expect(quickAddField)
    let keyboard = app.keyboards.firstMatch
    for _ in 0..<3 where !keyboard.exists {
      quickAddField.tap()
      _ = keyboard.waitForExistence(timeout: 5)
    }
    expect(keyboard)
  }

  private func closeQuickAdd() {
    if UIDevice.current.userInterfaceIdiom == .pad { return }
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12)).tap()
    XCTAssertTrue(quickAddField.waitForNonExistence(timeout: 15), "The quick add sheet stays open")
  }

  private func clockTime(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "HH:mm"
    return formatter.string(from: date)
  }

  private func capture(_ name: String) {
    guard let directory = ProcessInfo.processInfo.environment["SCREENSHOTS"] else { return }
    sleep(1)
    let file = URL(fileURLWithPath: directory).appendingPathComponent("\(name).png")
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: file)
  }
}
