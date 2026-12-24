package io.github.mikaela0127.tandem

import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.View
import androidx.core.view.OneShotPreDrawListener
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.ReactApplication
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.uimanager.DisplayMetricsHolder

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "CO3"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  private var fontScale = 1f

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
    fontScale = resources.configuration.fontScale

    // From Android 15 the system no longer shrinks the window for the keyboard
    // (adjustResize), which then covers the field being filled in.
    if (Build.VERSION.SDK_INT >= 35) {
      ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
        view.setPadding(0, 0, 0, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
        insets
      }
    }
  }

  // React Native lays the page out again for a new text size, but tells JavaScript only when
  // the app comes back from the background, and the size can change while it is open. Told
  // after that layout, so that the pages drawn again are measured with the new size.
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    if (newConfig.fontScale == fontScale) return
    fontScale = newConfig.fontScale
    OneShotPreDrawListener.add(window.decorView) {
      (application as ReactApplication).reactHost?.currentReactContext?.emitDeviceEvent(
          "didUpdateDimensions", DisplayMetricsHolder.getDisplayMetricsWritableMap(fontScale.toDouble()))
    }
  }

  // React Native learns of a light/dark change only from an activity that is there when it
  // happens. A new activity in the same process asks again; nothing is sent if it is the same.
  override fun onResume() {
    super.onResume()
    (application as ReactApplication).reactHost?.onConfigurationChanged(this)
  }
}
