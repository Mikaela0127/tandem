import UIKit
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
