package io.github.mikaela0127.tandem

import android.os.Build
import android.provider.Settings
import android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
import android.view.WindowManager.LayoutParams
import android.view.inspector.WindowInspector
import androidx.core.content.res.ResourcesCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

/**
 * The screen while a chapter is read (main/utils/readingScreen.js): it does not go off by itself,
 * and can have a brightness of its own. Both belong to the app's window, so they hold only while
 * that is the one to be seen.
 */
class ReadingScreenModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName() = "ReadingScreen"

  /** `light`: from 0 to 1, or less than 0 for the system's. */
  @ReactMethod
  fun set(keepOn: Boolean, light: Double) {
    UiThreadUtil.runOnUiThread {
      val window = reactApplicationContext.currentActivity?.window ?: return@runOnUiThread
      if (keepOn) {
        window.addFlags(LayoutParams.FLAG_KEEP_SCREEN_ON)
      } else {
        window.clearFlags(LayoutParams.FLAG_KEEP_SCREEN_ON)
      }
      window.attributes =
          window.attributes.apply {
            screenBrightness =
                if (light < 0) LayoutParams.BRIGHTNESS_OVERRIDE_NONE else light.toFloat()
          }
    }
  }

  /**
   * `light`: the system's, from 0 to 1. `darkest`: where Android's own slider begins. Either is less
   * than 0 if it is not known.
   */
  @ReactMethod
  fun look(promise: Promise) {
    val most = limit("Maximum", 255)
    // 1 is the darkest that can be counted. Some makers count in finer steps than up to 255.
    fun light(count: Int) = if (count < 1) -1.0 else (count - 1.0) / (most - 1)
    val setting =
        Settings.System.getInt(
            reactApplicationContext.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 0)
    val precise = resource("MinimumFloat", "dimen")
    val darkest =
        if (precise == 0) -1f
        else ResourcesCompat.getFloat(reactApplicationContext.resources, precise)
    promise.resolve(
        Arguments.createMap().apply {
          putDouble("light", light(setting))
          putDouble("darkest", if (darkest < 0) light(limit("Minimum", 0)) else darkest.toDouble())
        })
  }

  private fun limit(name: String, otherwise: Int): Int {
    val id = resource(name, "integer")
    return if (id == 0) otherwise else reactApplicationContext.resources.getInteger(id)
  }

  private fun resource(name: String, type: String) =
      reactApplicationContext.resources.getIdentifier(
          "config_screenBrightnessSetting$name", type, "android")

  /** Android's own buttons under the dialog that came up last: dark ones on a `light` page. */
  @ReactMethod
  fun dressDialog(light: Boolean) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    UiThreadUtil.runOnUiThread {
      val dialog = WindowInspector.getGlobalWindowViews().lastOrNull() ?: return@runOnUiThread
      dialog.windowInsetsController?.setSystemBarsAppearance(
          if (light) APPEARANCE_LIGHT_NAVIGATION_BARS else 0, APPEARANCE_LIGHT_NAVIGATION_BARS)
    }
  }

  override fun invalidate() {
    set(false, -1.0)
    super.invalidate()
  }
}
