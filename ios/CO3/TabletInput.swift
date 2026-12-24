// The keyboard and the second mouse button of an iPad. The app says which keys it takes at
// the moment (main/utils/keyCommands.js); UIKit does the rest, the list that holding the
// Command key shows included. Nothing here runs on an iPhone: the app asks for no keys there.

import React
import UIKit

@objc(TabletInput)
final class TabletInput: RCTEventEmitter {
  private static weak var current: TabletInput?
  private static var keys: [[String: Any]] = []
  private var observed = false

  override class func requiresMainQueueSetup() -> Bool { false }
  override var methodQueue: DispatchQueue! { .main }
  override func supportedEvents() -> [String]! { ["keyCommand", "secondaryClick"] }
  override func startObserving() { observed = true }
  override func stopObserving() { observed = false }

  /// `keys`: { id, title, input, command, control, shift }.
  @objc(setKeys:)
  func setKeys(_ keys: [[String: Any]]) {
    TabletInput.current = self
    TabletInput.keys = keys
  }

  private static func send(_ name: String, _ body: [String: Any]) {
    guard let module = current, module.observed else { return }
    module.sendEvent(withName: name, body: body)
  }

  static func commands(action: Selector) -> [UIKeyCommand] {
    let first = UIResponder.first
    let typing = first is UITextField || first is UITextView
    return keys.compactMap { key in
      guard let input = key["input"] as? String else { return nil }
      let name = names[input] ?? input
      let modifiers = flags(key)
      let plain = modifiers.isDisjoint(with: [.command, .control])
      // A key that a text field could want stays with the field.
      if typing && plain && name != UIKeyCommand.inputEscape { return nil }
      let command = UIKeyCommand(input: name, modifierFlags: modifiers, action: action)
      // Without a title the list of shortcuts leaves it out.
      if let title = key["title"] as? String, !title.isEmpty {
        command.title = title
        command.discoverabilityTitle = title
      }
      // Else the arrows and the space bar would scroll whatever UIKit holds to be in focus.
      command.wantsPriorityOverSystemBehavior = plain && !typing
      return command
    }
  }

  static func pressed(_ command: UIKeyCommand) {
    let key = keys.first {
      let input = $0["input"] as? String ?? ""
      return (names[input] ?? input) == command.input && flags($0) == command.modifierFlags
    }
    if let id = key?["id"] as? String { send("keyCommand", ["id": id]) }
  }

  private static func flags(_ key: [String: Any]) -> UIKeyModifierFlags {
    var flags: UIKeyModifierFlags = []
    if key["command"] as? Bool == true { flags.insert(.command) }
    if key["control"] as? Bool == true { flags.insert(.control) }
    if key["shift"] as? Bool == true { flags.insert(.shift) }
    return flags
  }

  private static let names = [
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
    let click = UITapGestureRecognizer(target: SecondaryClick.shared, action: #selector(SecondaryClick.clicked))
    click.buttonMaskRequired = .secondary
    click.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.indirectPointer.rawValue)]
    click.cancelsTouchesInView = false
    window.addGestureRecognizer(click)
  }

  private final class SecondaryClick: NSObject {
    static let shared = SecondaryClick()

    @objc func clicked(_ click: UITapGestureRecognizer) {
      guard let window = click.view as? UIWindow else { return }
      let point = click.location(in: window)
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
