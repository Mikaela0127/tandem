package io.github.mikaela0127.tandem

import android.app.Application
import androidx.lifecycle.ProcessLifecycleOwner
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.defaults.DefaultReactNativeHost
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.modules.network.ReactCookieJarContainer
import com.swmansion.rnscreens.RNScreensPackage;
import java.io.File

class MainApplication : Application(), ReactApplication {

  override val reactNativeHost: ReactNativeHost =
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
                add(LibrarySchedulerPackage())
                add(OnDeviceTranslationPackage())
                add(TabletInputPackage())
                add(ReadingScreenPackage())
            }

        override fun getJSMainModuleName(): String = "index"

        override fun getUseDeveloperSupport(): Boolean = BuildConfig.DEBUG

        override val isNewArchEnabled: Boolean = BuildConfig.IS_NEW_ARCHITECTURE_ENABLED
        override val isHermesEnabled: Boolean = BuildConfig.IS_HERMES_ENABLED
      }

  override val reactHost: ReactHost
    get() = getDefaultReactHost(applicationContext, reactNativeHost)

  override fun onCreate() {
    super.onCreate()
    ProcessLifecycleOwner.get().lifecycle.addObserver(AppForegroundTracker)
    // The folder of React Native's cache, which earlier versions had. It kept AO3's answers in
    // plain text, and AO3 sends the session with every page. No file but the cookie store should
    // hold that.
    File(cacheDir, "http-cache").deleteRecursively()
    // React Native's client without that cache (no timeouts), plus the redirect guard for
    // translation provider requests. Built once, so every caller shares one connection
    // pool; each gets its own cookie jar container, as NetworkingModule expects.
    val base by lazy {
      OkHttpClientProvider.createClientBuilder()
          .addNetworkInterceptor(ProviderRedirectGuard())
          .build()
    }
    OkHttpClientProvider.setOkHttpClientFactory(
        OkHttpClientFactory { base.newBuilder().cookieJar(ReactCookieJarContainer()).build() })
    loadReactNative(this)
  }
}