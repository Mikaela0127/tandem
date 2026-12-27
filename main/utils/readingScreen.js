// The screen while a chapter is read: it does not go off by itself, and can have a brightness of its
// own. The native module ReadingScreen does both (ReadingScreenModule.kt, ios/CO3/ReadingScreen.swift).
//
// On Android the brightness is that of the app's window. On iOS it is the whole device's: the module
// puts it back whenever the app is left, and here it is set again when the app comes back.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';
import { EDGE_TO_EDGE } from './edgeToEdge';
import { IS_MAC } from './tablet';

const native = NativeModules.ReadingScreen;
const IS_ANDROID = Platform.OS === 'android';

/** Not on a Mac: its screens are not the app's to change. */
export const HAS_BRIGHTNESS = !!native && !IS_MAC;

// So long after the last touch or scroll the screen may go off again, when the system wants it to.
const REST = 10 * 60 * 1000;
// So long the app is in front again before its brightness is set anew. While the notifications are
// pulled down iOS has it in front for a moment, and the brightness put back before that takes a while.
const SETTLED = 300;

// Android's brightness is an amount of light, of which the eye takes a twelfth for half of all there
// is. Its own slider goes by the curve called hybrid log-gamma, from the darkest that the device
// allows, and so does the one here. What iOS takes is the place of its slider.
let darkest = 0.01;
const A = 0.17883277;
const B = 0.28466892;
const C = 0.55991073;
const toLight = place => {
  if (!IS_ANDROID) return place;
  const twelfths = place <= 0.5 ? (2 * place) ** 2 : Math.exp((place - C) / A) + B;
  return darkest + ((1 - darkest) * twelfths) / 12;
};
const toPlace = light => {
  if (!IS_ANDROID) return light;
  const twelfths = (12 * Math.max(0, light - darkest)) / (1 - darkest);
  return Math.min(1, twelfths <= 1 ? Math.sqrt(twelfths) / 2 : A * Math.log(twelfths - B) + C);
};

// Both as places of the slider, from 0 to 1. `own`: the brightness chosen in the reader, kept while the
// app runs, or null for the system's. `system`: the system's, when it was last looked at.
let brightness = { own: null, system: 0.5 };
const listeners = new Set();

const change = changes => {
  brightness = { ...brightness, ...changes };
  listeners.forEach(listener => listener());
};
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useBrightness = () => useSyncExternalStore(subscribe, () => brightness);

/** `own`: from 0 to 1, or null for the system's. */
export const setBrightness = own => change({ own });

/** Brighter, or darker if `by` is less than 0, than it is now. */
export const moveBrightness = by =>
  setBrightness(Math.min(1, Math.max(0, (brightness.own ?? brightness.system) + by)));

/** Finds out the system's brightness: the reader or the light in the room may have changed it. */
export async function lookAtBrightness() {
  if (!HAS_BRIGHTNESS) return;
  const { light, taken, darkest: least } = await native.look();
  if (least >= 0) darkest = least;
  change({
    ...(light >= 0 && { system: toPlace(light) }),
    // Changed by hand over the open reader, as in iOS's Control Centre: that one holds now.
    ...(taken && { own: null }),
  });
}

/**
 * Android's own buttons under a dialog that covers the reader. React Native gives them the look of the
 * app's theme, and the paper can be dark in the light app.
 */
export const dressDialog = theme => {
  if (EDGE_TO_EDGE) native?.dressDialog(theme.name === 'light');
};

/**
 * For the reader while it is `focused`: sets the chosen brightness and, if `keepOn`, keeps the screen
 * on. Returns what to call at every touch and scroll.
 */
export function useReadingScreen(focused, keepOn) {
  const awake = useRef(null);
  useEffect(() => {
    if (!native || !focused) return undefined;
    let current = true;
    let resting = false;
    // Another app is in use. It can be the other half of a split screen: this half is still seen then,
    // and up to Android 9 no timer runs in it that would let the screen go off.
    let away = IS_ANDROID && AppState.currentState === 'background';
    let timer;
    const send = () => {
      const { own } = brightness;
      native.set(keepOn && !resting && !away, HAS_BRIGHTNESS && own !== null ? toLight(own) : -1);
    };
    const rest = value => {
      resting = value;
      send();
    };
    awake.current = () => {
      clearTimeout(timer);
      timer = setTimeout(rest, REST, true);
      if (resting) rest(false);
    };
    const comeBack = async () => {
      await lookAtBrightness();
      if (!current) return;
      awake.current();
      send();
    };
    let settling;
    const appState = AppState.addEventListener('change', state => {
      clearTimeout(settling);
      away = IS_ANDROID && state !== 'active';
      if (away) send();
      else if (state === 'active') settling = setTimeout(comeBack, SETTLED);
    });
    // Android's notifications only take the focus from the app, and have the brightness in them too.
    const focus = IS_ANDROID ? AppState.addEventListener('focus', lookAtBrightness) : null;
    const unsubscribe = subscribe(send);
    awake.current();
    send();
    lookAtBrightness();
    return () => {
      current = false;
      awake.current = null;
      clearTimeout(timer);
      clearTimeout(settling);
      appState.remove();
      focus?.remove();
      unsubscribe();
      native.set(false, -1);
    };
  }, [focused, keepOn]);
  return useCallback(() => awake.current?.(), []);
}
