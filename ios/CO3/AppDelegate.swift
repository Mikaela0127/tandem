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

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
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
