package io.github.mikaela0127.tandem

import android.app.Activity
import android.os.Build
import android.view.KeyEvent
import android.view.KeyboardShortcutInfo
import android.view.View
import android.view.inspector.WindowInspector
import android.widget.EditText
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import java.util.Collections
import java.util.WeakHashMap

/**
 * The hardware keyboard of an Android tablet, as ios/CO3/TabletInput.swift has it for an iPad. The
 * app says which keys it takes at the moment (main/utils/keyCommands.js), and [MainActivity] asks
 * here before anything else gets a key. A phone never names any, and nothing here runs there.
 */
class TabletInputModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName() = "TabletInput"

  /** `keys`: { id, title, input, command, control, shift }. */
  @ReactMethod
  fun setKeys(keys: ReadableArray) {
    context = reactApplicationContext
    TabletInputModule.keys =
        (0 until keys.size()).mapNotNull { index ->
          val key = keys.getMap(index) ?: return@mapNotNull null
          Key(
              id = key.getString("id") ?: return@mapNotNull null,
              title = key.getString("title").orEmpty(),
              code = codeOf(key.getString("input").orEmpty()) ?: return@mapNotNull null,
              // Ctrl stands for both keys of an iPad: the Meta key belongs to the system here.
              ctrl = key.getBoolean("command") || key.getBoolean("control"),
              shift = key.getBoolean("shift"))
        }
  }

  /**
   * Whether a keyboard or a mouse was used last, and not a finger. Android then always gives the
   * focus to some view, also when the one that had it goes away or was left.
   */
  @ReactMethod(isBlockingSynchronousMethod = true)
  fun focusByKeys(): Boolean =
      reactApplicationContext.currentActivity?.window?.decorView?.isInTouchMode == false

  /**
   * To be called when a dialog has come up. Android closes a dialog when Escape goes down, and
   * React Native asks the app to close it when Escape comes up again: too late, the app would hold
   * it to be open for good. Here the first of the two is kept from the dialogs that are open.
   */
  @ReactMethod
  fun guardDialogs() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    UiThreadUtil.runOnUiThread {
      WindowInspector.getGlobalWindowViews().filter(guarded::add).forEach { window ->
        window.addOnUnhandledKeyEventListener { _, event ->
          val escape = event.keyCode == KeyEvent.KEYCODE_ESCAPE
          // Who takes a key going down gets it coming up too: that one is for the dialog.
          if (escape && event.action == KeyEvent.ACTION_UP) window.dispatchKeyEvent(event)
          escape
        }
      }
    }
  }

  // NativeEventEmitter calls these two.
  @ReactMethod fun addListener(@Suppress("UNUSED_PARAMETER") name: String) = Unit

  @ReactMethod fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Double) = Unit

  override fun invalidate() {
    if (context === reactApplicationContext) context = null
    super.invalidate()
  }

  private class Key(
      val id: String,
      val title: String,
      val code: Int,
      val ctrl: Boolean,
      val shift: Boolean,
  ) {
    /** Scrolls on while it is held. Any other key acts once, however long it is held. */
    val repeats = !ctrl && code in SCROLLING

    fun matches(event: KeyEvent) =
        event.keyCode == code &&
            event.isCtrlPressed == ctrl &&
            event.isShiftPressed == shift &&
            !event.isAltPressed &&
            !event.isMetaPressed
  }

  companion object {
    @Volatile private var context: ReactApplicationContext? = null

    /** Null until the app names its keys, which it does on a tablet only. */
    @Volatile private var keys: List<Key>? = null

    /** The keys that are down and were taken: what follows until they are up is taken too. */
    private val held = HashSet<Int>()

    private val guarded: MutableSet<View> = Collections.newSetFromMap(WeakHashMap())

    private val SCROLLING =
        setOf(
            KeyEvent.KEYCODE_SPACE,
            KeyEvent.KEYCODE_DPAD_UP,
            KeyEvent.KEYCODE_DPAD_DOWN,
            KeyEvent.KEYCODE_DPAD_LEFT,
            KeyEvent.KEYCODE_DPAD_RIGHT,
            KeyEvent.KEYCODE_PAGE_UP,
            KeyEvent.KEYCODE_PAGE_DOWN)

    // By the place of the key: where a keyboard has another sign on it, as "[" on a German one,
    // the key still works.
    private fun codeOf(input: String): Int? =
        when (input) {
          "escape" -> KeyEvent.KEYCODE_ESCAPE
          "up" -> KeyEvent.KEYCODE_DPAD_UP
          "down" -> KeyEvent.KEYCODE_DPAD_DOWN
          "left" -> KeyEvent.KEYCODE_DPAD_LEFT
          "right" -> KeyEvent.KEYCODE_DPAD_RIGHT
          "pageUp" -> KeyEvent.KEYCODE_PAGE_UP
          "pageDown" -> KeyEvent.KEYCODE_PAGE_DOWN
          "home" -> KeyEvent.KEYCODE_MOVE_HOME
          "end" -> KeyEvent.KEYCODE_MOVE_END
          " " -> KeyEvent.KEYCODE_SPACE
          "[" -> KeyEvent.KEYCODE_LEFT_BRACKET
          else ->
              when (val sign = input.singleOrNull()) {
                in '0'..'9' -> KeyEvent.KEYCODE_0 + (sign!! - '0')
                in 'a'..'z' -> KeyEvent.KEYCODE_A + (sign!! - 'a')
                else -> null
              }
        }

    private fun send(name: String, body: WritableMap) {
      context?.takeIf { it.hasActiveReactInstance() }?.emitDeviceEvent(name, body)
    }

    /** The keys with a title, for the list of shortcuts that Android shows (Meta+/). */
    fun shortcuts(): List<KeyboardShortcutInfo> =
        keys.orEmpty().filter { it.title.isNotEmpty() }.map {
          val ctrl = if (it.ctrl) KeyEvent.META_CTRL_ON else 0
          KeyboardShortcutInfo(it.title, it.code, if (it.shift) ctrl or KeyEvent.META_SHIFT_ON else ctrl)
        }

    /** True if the key is the app's, and nothing else may have it. */
    fun takes(event: KeyEvent, activity: Activity): Boolean {
      val keys = keys ?: return false
      val code = event.keyCode
      if (event.action != KeyEvent.ACTION_DOWN) return held.remove(code)
      val first = event.repeatCount == 0
      if (first) held.remove(code)
      val key = if (first || code in held) keys.find { it.matches(event) } else null
      // A key that a text field could want stays with the field. (A web view always claims to be
      // one, so it is not asked: a page with fields in it leaves the app no keys at all.)
      val wanted =
          key != null &&
              (key.ctrl || code == KeyEvent.KEYCODE_ESCAPE || activity.currentFocus !is EditText)
      if (wanted && (first || key!!.repeats)) {
        val body = Arguments.createMap()
        body.putString("id", key!!.id)
        if (!first) body.putBoolean("held", true)
        send("keyCommand", body)
      }
      // Escape is never left over: Android can make Back of a key that nobody took, which would
      // leave the page.
      val taken = wanted || code in held || code == KeyEvent.KEYCODE_ESCAPE
      if (taken) held.add(code)
      return taken
    }
  }
}
