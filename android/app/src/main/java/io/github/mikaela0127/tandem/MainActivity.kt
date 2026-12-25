package io.github.mikaela0127.tandem

import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.KeyboardShortcutGroup
import android.view.Menu
import android.view.MotionEvent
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

  // From Android 15 a text view breaks its lines by the outline of the letters. React Native
  // measures them without it, so a text that just fits is drawn with a line more than it has
  // room for, and its end is cut off: mostly in the narrow panels of a tablet.
  private val isTablet: Boolean
    get() {
      val screen = windowManager.maximumWindowMetrics.bounds
      return minOf(screen.width(), screen.height()) / resources.displayMetrics.density >= 599.5f
    }

  private fun styleText() {
    if (Build.VERSION.SDK_INT >= 35 && isTablet) theme.applyStyle(R.style.TabletText, true)
  }

  // Tandem's own light or dark theme can differ from the system's. AppCompat then lays the theme
  // of the app over everything once more, just before this.
  override fun onNightModeChanged(mode: Int) {
    super.onNightModeChanged(mode)
    styleText()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    styleText()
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

  override fun dispatchKeyEvent(event: KeyEvent): Boolean =
      TabletInputModule.takesKey(event, this) || super.dispatchKeyEvent(event)

  override fun dispatchTouchEvent(event: MotionEvent): Boolean =
      TabletInputModule.takesTouch(event, this) || super.dispatchTouchEvent(event)

  // Here a mouse tells which button went down.
  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
      TabletInputModule.takesClick(event, this) || super.dispatchGenericMotionEvent(event)

  override fun onProvideKeyboardShortcuts(
      data: MutableList<KeyboardShortcutGroup>,
      menu: Menu?,
      deviceId: Int
  ) {
    super.onProvideKeyboardShortcuts(data, menu, deviceId)
    val shortcuts = TabletInputModule.shortcuts()
    if (shortcuts.isNotEmpty()) {
      data.add(KeyboardShortcutGroup(getString(R.string.app_name), shortcuts))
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
