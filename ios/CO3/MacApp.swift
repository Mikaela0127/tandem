// What only the Mac app has: a menu bar with the app's own commands, a save panel that says when
// a file could not be written, time to save when it quits, and a library that Time Machine keeps.
// Nothing here is in the iOS app.

#if targetEnvironment(macCatalyst)
import React
import UIKit
import UniformTypeIdentifiers

/// What is used here of AppKit's NSSavePanel. AppKit is there in a Mac Catalyst app, but its
/// headers are not.
@objc private protocol SavePanel {
  var nameFieldStringValue: String { get set }
  var allowedContentTypes: [UTType] { get set }
  var showsTagField: Bool { get set }
  @objc(URL) var url: URL? { get }
  @objc(beginSheetModalForWindow:completionHandler:)
  func begin(over window: NSObject, completion: @escaping (Int) -> Void)
}

extension TabletInput {
  /// The keys of the menu bar. The menu takes them, so that they do not count twice.
  static var menuKeys: Set<String> = []
  /// What the menu bar gets beside the system's entries, by its place there.
  private static var menuParts: [String: UIMenu] = [:]
  private static var menuBarSet = false
  /// The one whose app listens for the end. It does so from the first chapter on that is opened.
  private static weak var saver: TabletInput?
  private static let saved = DispatchSemaphore(value: 0)
  private static var unfinished = UIBackgroundTaskIdentifier.invalid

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
    // Over the window: the panel to open or to save a file.
    let panelShown = window?.value(forKey: "attachedSheet") != nil
    guard !title.isEmpty, !alertShown, !panelShown, !ofField else {
      command.attributes = .disabled
      return
    }
    command.title = title
    command.attributes = []
  }

  /// The app's window as AppKit has it. Also while the app is hidden or the window is in the Dock, when
  /// AppKit says that it cannot be the main window: a panel that opens over it brings it back.
  private static var window: NSObject? {
    let app = (NSClassFromString("NSApplication") as AnyObject).value(forKey: "sharedApplication") as? NSObject
    let windows = app?.value(forKey: "windows") as? [NSObject] ?? []
    guard let panel = NSClassFromString("NSPanel") else { return nil }
    return windows.first {
      !$0.isKind(of: panel) && ($0.value(forKey: "styleMask") as? Int ?? 0) & 1 != 0 // NSWindowStyleMaskTitled
    }
  }

  /// Asks where to keep the file at `path`, and copies it there. Gives false when the reader closes
  /// the panel. UIKit's document picker shows the same panel, but if the file cannot be written, for
  /// want of space say, it tells nobody and takes every click from then on.
  @objc(savePanel:resolve:reject:)
  func savePanel(
    _ path: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    let file = URL(fileURLWithPath: path)
    guard let window = TabletInput.window, let type = NSClassFromString("NSSavePanel") as? NSObject.Type
    else { return reject("save_panel", "The save panel could not be opened", nil) }
    let panel = unsafeBitCast(type.init(), to: SavePanel.self)
    panel.nameFieldStringValue = file.lastPathComponent
    panel.allowedContentTypes = [UTType(filenameExtension: file.pathExtension) ?? .data]
    panel.showsTagField = false
    panel.begin(over: window) { answer in
      guard answer == 1, let place = panel.url else { return resolve(false) } // NSModalResponseOK
      // As with `hold`: an app that the reader closes now ends when the file is whole.
      let app = UIApplication.shared
      var copying = UIBackgroundTaskIdentifier.invalid
      copying = app.beginBackgroundTask(withName: "Save a file") { app.endBackgroundTask(copying) }
      DispatchQueue.global(qos: .userInitiated).async {
        defer { app.endBackgroundTask(copying) }
        do {
          // Atomic: a file of the same name stays as it was until the new one is whole.
          try Data(contentsOf: file, options: .alwaysMapped).write(to: place, options: .atomic)
          resolve(true)
        } catch {
          // The reason alone: with the file's name before it, a message is cut before the reason.
          let reason = (error as NSError).localizedFailureReason ?? error.localizedDescription
          reject("save_panel", reason, error)
        }
      }
    }
  }

  /// From `true` to `false` the app does not end. macOS waits for a background task, for 35 seconds at
  /// most, and until then all goes on as usual.
  @objc(hold:)
  func hold(_ on: Bool) {
    let app = UIApplication.shared
    if TabletInput.unfinished != .invalid { app.endBackgroundTask(TabletInput.unfinished) }
    TabletInput.unfinished = on
      ? app.beginBackgroundTask(withName: "Finish before quitting") { self.hold(false) }
      : .invalid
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

/// The SQLite module makes the folder of the databases, and marks it as left out of backups. On an iPhone
/// that is iCloud, on a Mac Time Machine, which would then lose the library. The translations are in the
/// same folder and go into no backup, so they get the mark themselves: also the file next to them, where
/// SQLite writes first, and where the newest of them stay.
enum DatabaseFolder {
  static func keepLibraryInTimeMachine(
    under library: URL = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
  ) {
    let files = FileManager.default
    var folder = library.appendingPathComponent("LocalDatabase", isDirectory: true)
    let translations = ["translations.db", "translations.db-wal"].map { folder.appendingPathComponent($0) }
    var mark = URLResourceValues()
    do {
      try files.createDirectory(at: folder, withIntermediateDirectories: true)
      // Only a file that is there can have the mark. SQLite takes an empty one for a new database.
      // First, so that no backup finds them without it, also if this is cut short.
      mark.isExcludedFromBackup = true
      for var file in translations {
        if !files.fileExists(atPath: file.path) { try Data().write(to: file, options: .withoutOverwriting) }
        try file.setResourceValues(mark)
      }
      mark.isExcludedFromBackup = false
      try folder.setResourceValues(mark)
    } catch {
      NSLog("The library may be missing in Time Machine: %@", error.localizedDescription)
    }
  }
}

extension AppDelegate {
  override func validate(_ command: UICommand) {
    super.validate(command)
    if command.action == #selector(keyPressed) { TabletInput.validate(command) }
  }

  func applicationWillTerminate(_ application: UIApplication) {
    TabletInput.quit()
  }
}
#endif
