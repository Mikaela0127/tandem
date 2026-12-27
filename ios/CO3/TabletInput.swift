// The keyboard and the second mouse button of an iPad or a Mac. The app says which keys it
// takes at the moment (main/utils/keyCommands.js); UIKit does the rest, the list that holding
// the Command key shows included. Nothing here runs on an iPhone: the app asks for no keys there.

import React
import UIKit

@objc(TabletInput)
final class TabletInput: RCTEventEmitter {
  private static weak var current: TabletInput?
  static var keys: [[String: Any]] = []
  private var observed = false

  override class func requiresMainQueueSetup() -> Bool { false }
  override var methodQueue: DispatchQueue! { .main }
  override func supportedEvents() -> [String]! { ["keyCommand", "secondaryClick", "quit"] }
  override func startObserving() { observed = true }
  override func stopObserving() { observed = false }

  /// `keys`: { id, title, input, command, control, shift }.
  @objc(setKeys:)
  func setKeys(_ keys: [[String: Any]]) {
    TabletInput.current = self
    TabletInput.keys = keys
  }

  @discardableResult
  static func send(_ name: String, _ body: [String: Any]) -> Bool {
    guard let module = current, module.observed else { return false }
    module.sendEvent(withName: name, body: body)
    return true
  }

  /// An alert has a window of its own over the app, and the keys with it.
  static var alertShown: Bool { (keyWindow?.windowLevel ?? .normal) > .normal }

  static var typing: Bool {
    let first = UIResponder.first
    return first is UITextField || first is UITextView
  }

  static func commands(action: Selector) -> [UIKeyCommand] {
    if alertShown { return [] }
    let typing = typing
    return keys.compactMap { key in
      guard let input = key["input"] as? String else { return nil }
#if targetEnvironment(macCatalyst)
      if let id = key["id"] as? String, menuKeys.contains(id) { return nil }
#endif
      let name = names[input] ?? input
      let modifiers = flags(key)
      let plain = modifiers.isDisjoint(with: [.command, .control])
      // A key that a text field could want stays with the field.
      if typing && plain && name != UIKeyCommand.inputEscape { return nil }
      let command: UIKeyCommand
      if let title = key["title"] as? String, !title.isEmpty {
        // With its id: UIKit can move a sign to the key that another keyboard has it on.
        command = UIKeyCommand(
          title: title, action: action, input: name, modifierFlags: modifiers, propertyList: key["id"])
        command.discoverabilityTitle = title
      } else {
        // Without a title the list of shortcuts leaves it out.
        command = UIKeyCommand(input: name, modifierFlags: modifiers, action: action)
      }
      // Else the arrows and the space bar would scroll whatever UIKit holds to be in focus.
      command.wantsPriorityOverSystemBehavior = plain && !typing
      return command
    }
  }

  private static var keyWindow: UIWindow? {
    UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap(\.windows)
      .first(where: \.isKeyWindow)
  }

  static func pressed(_ command: UIKeyCommand) {
    if let id = command.propertyList as? String {
      send("keyCommand", ["id": id])
      return
    }
    let key = keys.first {
      let input = $0["input"] as? String ?? ""
      return (names[input] ?? input) == command.input && flags($0) == command.modifierFlags
    }
    if let id = key?["id"] as? String { send("keyCommand", ["id": id]) }
  }

  static func flags(_ key: [String: Any]) -> UIKeyModifierFlags {
    var flags: UIKeyModifierFlags = []
    if key["command"] as? Bool == true { flags.insert(.command) }
    if key["control"] as? Bool == true { flags.insert(.control) }
    if key["shift"] as? Bool == true { flags.insert(.shift) }
    return flags
  }

  static let names = [
    "escape": UIKeyCommand.inputEscape,
    "up": UIKeyCommand.inputUpArrow,
    "down": UIKeyCommand.inputDownArrow,
    "left": UIKeyCommand.inputLeftArrow,
    "right": UIKeyCommand.inputRightArrow,
    "pageUp": UIKeyCommand.inputPageUp,
    "pageDown": UIKeyCommand.inputPageDown,
    "home": UIKeyCommand.inputHome,
    "end": UIKeyCommand.inputEnd,
  ]

  /// Reports a click with the second button on a view whose `nativeID` starts with "menu:".
  /// The touch itself does not reach React Native (TabletInput.m): there it would be a tap.
  static func watchSecondaryClicks(in window: UIWindow) {
    guard UIDevice.current.userInterfaceIdiom == .pad else { return }
#if targetEnvironment(macCatalyst)
    // A Mac gives this button to context menus only.
    window.addInteraction(UIContextMenuInteraction(delegate: SecondaryClick.shared))
#else
    let click = UITapGestureRecognizer(target: SecondaryClick.shared, action: #selector(SecondaryClick.clicked))
    click.buttonMaskRequired = .secondary
    click.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.indirectPointer.rawValue)]
    click.cancelsTouchesInView = false
    window.addGestureRecognizer(click)
#endif
  }

  fileprivate final class SecondaryClick: NSObject {
    static let shared = SecondaryClick()

    @objc func clicked(_ click: UITapGestureRecognizer) {
      guard let window = click.view as? UIWindow else { return }
      report(click.location(in: window), in: window)
    }

    func report(_ point: CGPoint, in window: UIWindow) {
      var view = window.hitTest(point, with: nil)
      let nativeId = NSSelectorFromString("nativeId")
      while let candidate = view {
        if candidate.responds(to: nativeId),
           let id = candidate.perform(nativeId)?.takeUnretainedValue() as? String,
           id.hasPrefix("menu:") {
          TabletInput.send("secondaryClick", ["id": id, "x": point.x, "y": point.y])
          return
        }
        view = candidate.superview
      }
    }
  }
}

#if targetEnvironment(macCatalyst)
extension TabletInput.SecondaryClick: UIContextMenuInteractionDelegate {
  // The app draws its menus itself.
  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    if let window = interaction.view as? UIWindow { report(location, in: window) }
    return nil
  }
}
#endif

private extension UIResponder {
  private static weak var found: UIResponder?

  /// What has the keyboard at the moment.
  static var first: UIResponder? {
    found = nil
    UIApplication.shared.sendAction(#selector(tandemReportFirst), to: nil, from: nil, for: nil)
    return found
  }

  @objc private func tandemReportFirst() { UIResponder.found = self }
}
