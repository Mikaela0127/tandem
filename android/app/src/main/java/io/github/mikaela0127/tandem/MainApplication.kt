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

class MainApplication : Application(), ReactApplication {

  override val reactNativeHost: ReactNativeHost =
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
                add(LibrarySchedulerPackage())
                add(OnDeviceTranslationPackage())
                add(TabletInputPackage())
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
    // React Native's default client (10 MB cache, no timeouts) plus the redirect guard
    // for translation provider requests. Built once, so every caller shares one cache
    // directory and connection pool; each gets its own cookie jar container, as
    // NetworkingModule expects.
    val base by lazy {
      OkHttpClientProvider.createClientBuilder(applicationContext)
          .addNetworkInterceptor(ProviderRedirectGuard())
          .build()
    }
    OkHttpClientProvider.setOkHttpClientFactory(
        OkHttpClientFactory { base.newBuilder().cookieJar(ReactCookieJarContainer()).build() })
    loadReactNative(this)
  }
}