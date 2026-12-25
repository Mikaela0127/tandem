// What only the Mac app has: a menu bar with the app's own commands, a network cache without a
// file, and time to save when it quits. Nothing here is in the iOS app.

#if targetEnvironment(macCatalyst)
import UIKit

extension TabletInput {
  /// The keys of the menu bar. The menu takes them, so that they do not count twice.
  static var menuKeys: Set<String> = []
  /// What the menu bar gets beside the system's entries, by its place there.
  private static var menuParts: [String: UIMenu] = [:]
  private static var menuBarSet = false
  /// The one whose app listens for the end. It does so from the first chapter on that is opened.
  private static weak var saver: TabletInput?
  private static let saved = DispatchSemaphore(value: 0)

  /// `menus`: { place, title, groups } (main/utils/macMenu.js). Each entry of a group is a key as
  /// in `setKeys`, and can be chosen while the app takes that key. They are in `language`.
  @objc(setMenus:language:)
  func setMenus(_ menus: [[String: Any]], language: String) {
    TabletInput.speak(language)
    guard #available(iOS 26.0, *) else { return }
    TabletInput.menuParts = [:]
    TabletInput.menuKeys = []
    for menu in menus {
      guard let place = menu["place"] as? String, let groups = menu["groups"] as? [[[String: Any]]] else { continue }
      let children = groups.map { group in
        UIMenu(options: .displayInline, children: group.compactMap { key -> UIKeyCommand? in
          guard let id = key["id"] as? String, let input = key["input"] as? String else { return nil }
          TabletInput.menuKeys.insert(id)
          return UIKeyCommand(
            title: key["title"] as? String ?? "", action: #selector(AppDelegate.keyPressed),
            input: TabletInput.names[input] ?? input, modifierFlags: TabletInput.flags(key), propertyList: id)
        })
      }
      TabletInput.menuParts[place] = UIMenu(
        title: menu["title"] as? String ?? "", identifier: UIMenu.Identifier("tandem.\(place)"),
        options: menu["title"] == nil ? .displayInline : [], children: children)
    }

    // UIKit takes the first handler and no other one. It calls it again to build the bar anew.
    guard !TabletInput.menuBarSet else { return UIMainMenuSystem.shared.setNeedsRebuild() }
    TabletInput.menuBarSet = true
    UIMainMenuSystem.shared.setBuildConfiguration(UIMainMenuSystem.Configuration()) { builder in
      let found = TabletInput.menuParts
      // What the system offers of itself for documents, formatted text and toolbars.
      let unused: [UIMenu.Identifier] = [
        .newItem, .open, .document, .print, .find, .format, .toolbar, .sidebar,
      ]
      for group in unused { builder.remove(menu: group) }
      // What held .find is empty now, and would be drawn as one more line.
      builder.replaceChildren(ofMenu: .edit) { $0.filter { ($0 as? UIMenu)?.children.isEmpty != true } }
      if let menu = found["settings"] { builder.replaceChildren(ofMenu: .preferences) { _ in [menu] } }
      if let menu = found["search"] { builder.insertChild(menu, atEndOfMenu: .edit) }
      if let menu = found["sidebar"] { builder.insertChild(menu, atStartOfMenu: .view) }
      if let menu = found["chapter"] { builder.insertSibling(menu, afterMenu: .view) }
      if let menu = found["go"] { builder.insertSibling(menu, afterMenu: .view) }
      // The app has no help book. What stays of this menu is macOS's search for entries.
      builder.replaceChildren(ofMenu: .help) { _ in [] }
    }
  }

  /// The system's own entries follow when the app starts again: this is what macOS notes for an
  /// app that has a language of its own in System Settings.
  private static func speak(_ language: String) {
    let defaults = UserDefaults.standard
    let ofMac = defaults.persistentDomain(forName: UserDefaults.globalDomain)?["AppleLanguages"] as? [String] ?? []
    let found = Bundle.preferredLocalizations(from: Bundle.main.localizations, forPreferences: ofMac).first
    defaults.set(found == language ? nil : [language] + ofMac, forKey: "AppleLanguages")
  }

  /// Switches an entry of the menu bar on or off. Keys that stand in no menu are left alone.
  static func validate(_ command: UICommand) {
    guard let id = command.propertyList as? String, menuKeys.contains(id) else { return }
    let key = keys.first { $0["id"] as? String == id }
    let title = key?["title"] as? String ?? ""
    // With Command the arrows move the cursor of a text field.
    let ofField = typing && names[key?["input"] as? String ?? ""] != nil
    guard !title.isEmpty, !alertShown, !ofField else {
      command.attributes = .disabled
      return
    }
    command.title = title
    command.attributes = []
  }

  override func addListener(_ eventName: String!) {
    super.addListener(eventName)
    if eventName == "quit" { TabletInput.saver = self }
  }

  /// The app writes down where the reader is (main/utils/beforeQuit.js), and says when it has.
  static func quit() {
    if saver != nil, send("quit", [:]) { _ = saved.wait(timeout: .now() + 1) }
    // The system writes its file of cookies some time later. Without this, a login that was just
    // ended would stay in it.
    let written = DispatchSemaphore(value: 0)
    URLSession.shared.flush { written.signal() }
    _ = written.wait(timeout: .now() + 1)
    // React Native's threads still run, and crash on what C++ clears away at the end of an app.
    atexit { _exit(0) }
  }

  /// Called on the JavaScript thread, since the main one waits.
  @objc(saved)
  func quitNow() -> NSNumber {
    TabletInput.saved.signal()
    return true
  }
}

extension AppDelegate {
  /// The system's cache writes requests into a file, with the keys of translation services and the
  /// AO3 login in their headers. Those belong in the keychain, so this cache has no file.
  func application(
    _ application: UIApplication,
    willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    URLCache.shared = URLCache(memoryCapacity: 4 << 20, diskCapacity: 0)
    return true
  }

  override func validate(_ command: UICommand) {
    super.validate(command)
    if command.action == #selector(keyPressed) { TabletInput.validate(command) }
  }

  func applicationWillTerminate(_ application: UIApplication) {
    TabletInput.quit()
  }
}
#endif
