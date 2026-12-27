// The screen while a chapter is read (main/utils/readingScreen.js): it does not go off by itself, and
// can have a brightness of its own. iOS has one brightness for the whole device, and leaves it as an
// app has set it until the device is locked. So the one from before is put back whenever the app is
// not in front, and the app asks for its own again when it is.

import React
import UIKit

@objc(ReadingScreen)
final class ReadingScreen: NSObject, RCTInvalidating {
  /// The device's own brightness and the screen it belongs to, while the app has another one set.
  private var before: (screen: UIScreen, light: CGFloat)?
  /// What was put back when something came over the app, until the app sets its own again or is left.
  private var returned: CGFloat?
  /// Whether the screen is to stay on.
  private var keepOn = false { didSet { hold() } }
  /// What keeps the display of a Mac on: there UIKit's idle timer has no say.
  private var activity: NSObjectProtocol?

  private var screen: UIScreen? {
    UIApplication.shared.connectedScenes.lazy.compactMap { ($0 as? UIWindowScene)?.screen }.first
  }

  override init() {
    super.init()
    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(covered), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(
      self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
    // All that a Mac tells of a window that is hidden or in the Dock. React Native hears nothing.
    for name in [UIScene.didEnterBackgroundNotification, UIScene.didActivateNotification] {
      center.addObserver(self, selector: #selector(hold), name: name, object: nil)
    }
  }

  @objc static func requiresMainQueueSetup() -> Bool { false }
  @objc var methodQueue: DispatchQueue { .main }

  /// `light`: from 0 to 1, or less than 0 for the device's own.
  @objc(set:light:)
  func set(_ keepOn: Bool, light: Double) {
    self.keepOn = keepOn
    guard light >= 0 else {
      returned = nil
      return putBack()
    }
    // Not any more once the app is on its way out: nothing would put it back. And not on a monitor
    // beside an iPad, which has none that could be set: it says -1.
    guard UIApplication.shared.applicationState == .active, let screen = screen, screen.brightness >= 0
    else { return }
    returned = nil
    if before == nil { before = (screen, screen.brightness) }
    screen.brightness = light
  }

  /// `light`: the device's own brightness. `taken`: whether it was changed by hand while something lay
  /// over the app, as the Control Centre lets one do.
  @objc(look:reject:)
  func look(_ resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
    guard let now = screen?.brightness, now >= 0 else { return resolve(["light": -1]) }
    resolve(["light": before?.light ?? now, "taken": returned.map { abs($0 - now) > 0.05 } ?? false])
  }

  func invalidate() {
    keepOn = false
    putBack()
  }

  /// iOS heeds this only for the app in front. A Mac would keep its display on for a hidden one too.
  @objc private func hold() {
    #if targetEnvironment(macCatalyst)
    let shown = UIApplication.shared.connectedScenes.contains { $0.activationState != .background }
    if keepOn, shown, activity == nil {
      activity = ProcessInfo.processInfo.beginActivity(
        options: .idleDisplaySleepDisabled, reason: "A chapter is open")
    } else if !keepOn || !shown, let held = activity {
      ProcessInfo.processInfo.endActivity(held)
      activity = nil
    }
    #else
    UIApplication.shared.isIdleTimerDisabled = keepOn
    #endif
  }

  private func putBack() {
    guard let (screen, light) = before else { return }
    before = nil
    // For a moment after a change iOS still tells the old brightness, and leaves out one that equals it.
    screen.brightness = screen.brightness != light ? light : light > 0.5 ? light - 0.001 : light + 0.001
  }

  // Comes twice when the notifications are pulled down, with the app in front for a moment between.
  @objc private func covered() {
    returned = before?.light ?? returned
    putBack()
  }

  // The light in the room can have changed until the app is opened again, and the brightness with it.
  @objc private func left() { returned = nil }
}
