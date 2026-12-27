import UIKit
import WebKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // Before React Native, whose network session takes the shared cache it finds.
    NetworkCache.keepOffDisk()
    #if targetEnvironment(macCatalyst)
    // Before the SQLite module, which marks the folder when it is not there yet.
    DatabaseFolder.keepLibraryInTimeMachine()
    #endif

    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    // The window is created and React Native is started by `SceneDelegate` below:
    // apps built with the iOS 27 SDK must adopt the UIScene life cycle or UIKit stops
    // them at launch.
    return true
  }

  // The last place UIKit looks for the owner of a key, so these work over a dialog and
  // while a web view has the focus.
  override var keyCommands: [UIKeyCommand]? {
    TabletInput.commands(action: #selector(keyPressed))
  }

  @objc func keyPressed(_ command: UIKeyCommand) {
    TabletInput.pressed(command)
  }
}

// Declared in Info.plist (UIApplicationSceneManifest) as $(PRODUCT_MODULE_NAME).SceneDelegate.
// Kept in this file so the Xcode project needs no new file reference.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
          let appDelegate = UIApplication.shared.delegate as? AppDelegate,
          let factory = appDelegate.reactNativeFactory else {
      return
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    // Some libraries still look for the window on the app delegate.
    appDelegate.window = window

    factory.startReactNative(
      withModuleName: "CO3",
      in: window,
      launchOptions: nil
    )
    TabletInput.watchSecondaryClicks(in: window)
    // Last, so that the scripts already load on their own thread while WebKit starts.
    NetworkCache.removeAO3Pages()
  }

  // React Native drops a light/dark change that arrives in the background, and never looks
  // again. It ignores this when nothing changed.
  func sceneDidBecomeActive(_ scene: UIScene) {
    guard let window = window else { return }
    NotificationCenter.default.post(
      name: NSNotification.Name(rawValue: "RCTUserInterfaceStyleDidChangeNotification"),
      object: window,
      userInfo: ["traitCollection": window.traitCollection]
    )
  }

  // Already when the app switcher opens: an app that is swiped away there may end before the call
  // below has done its work.
  func sceneWillResignActive(_ scene: UIScene) {
    NetworkCache.removeAO3Pages()
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    NetworkCache.removeAO3Pages()
  }
}

// iOS keeps requests and answers in the caches folder, headers included and in plain text. The
// shared cache writes down what is sent, so the keys of translation services and the AO3 session.
// WebKit writes down what comes back, and AO3 sends the session with every page. No file should
// hold the keys in plain text, and none but the cookie store the session.
enum NetworkCache {
  // The files are those of earlier versions.
  static func keepOffDisk() {
    URLCache.shared = URLCache(memoryCapacity: 4 << 20, diskCapacity: 0)
    let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent(Bundle.main.bundleIdentifier!, isDirectory: true)
    for file in ["Cache.db", "Cache.db-shm", "Cache.db-wal", "fsCachedData"] {
      try? FileManager.default.removeItem(at: folder.appendingPathComponent(file))
    }
  }

  // Those of the hidden web view that passes AO3's bot check (main/web/WebviewFetcher.jsx). To keep
  // them off the disk, each page would need a store of its own, without the cookies of the check and
  // AO3's style sheets. So they go when the app is left, and at the next start if that was cut
  // short. The pictures that chapters show from other sites stay. WebKit is asked each time, never
  // its folder: that is another one on a device than in the simulator.
  static func removeAO3Pages() {
    let app = UIApplication.shared
    var task = UIBackgroundTaskIdentifier.invalid
    let end = {
      guard task != .invalid else { return }
      app.endBackgroundTask(task)
      task = .invalid
    }
    task = app.beginBackgroundTask(withName: "Remove AO3 pages", expirationHandler: end)
    let store = WKWebsiteDataStore.default()
    let types: Set = [WKWebsiteDataTypeDiskCache]
    func remove(then done: @escaping () -> Void) {
      store.fetchDataRecords(ofTypes: types) { records in
        let ao3 = records.filter { $0.displayName == "archiveofourown.org" }
        store.removeData(ofTypes: types, for: ao3, completionHandler: done)
      }
    }
    #if targetEnvironment(macCatalyst)
    // A Mac app is not suspended, but it only quits once this task has ended.
    remove(then: end)
    DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: end)
    #else
    remove {
      guard app.applicationState == .background else { return end() }
      // An app that was left runs on for some seconds, in which a page that was on its way is
      // still written down. After this it is suspended.
      DispatchQueue.main.asyncAfter(deadline: .now() + 10) {
        if app.applicationState == .background { remove(then: end) } else { end() }
      }
    }
    #endif
  }
}

// From iPadOS 26 a window that does not fill the screen has buttons of its own in the top left
// corner, and the safe area does not cover them. The app draws its own headers with Back or
// Search in that corner, so the safe area is made to end below the buttons.
class RootViewController: UIViewController {
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    keepClearOfWindowControls()
  }

  override func viewSafeAreaInsetsDidChange() {
    super.viewSafeAreaInsetsDidChange()
    keepClearOfWindowControls()
  }

  private func keepClearOfWindowControls() {
    guard #available(iOS 26.0, *), UIDevice.current.userInterfaceIdiom == .pad,
          let window = view.window else { return }
    // Asked of the window, whose own safe area does not include what is added here.
    let clear = window.edgeInsets(for: .safeArea(cornerAdaptation: .vertical)).top
    let extra = max(0, clear - window.safeAreaInsets.top)
    if abs(extra - additionalSafeAreaInsets.top) > 0.5 {
      additionalSafeAreaInsets.top = extra
    }
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func createRootViewController() -> UIViewController {
    RootViewController()
  }

  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}
