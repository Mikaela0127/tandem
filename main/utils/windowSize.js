import { useSyncExternalStore } from 'react';
import { Dimensions, PixelRatio } from 'react-native';
import { IS_ANDROID_TABLET } from './tablet';

// What the app's own view measures, on an Android tablet: up to Android 10 the system can
// give an app that has a part of the screen the width of the whole.
let measured = null;
const listeners = new Set();

/** The `onLayout` of the view around the whole app. */
export const onAppLayout = IS_ANDROID_TABLET
  ? ({ nativeEvent }) => {
      if (nativeEvent.layout.width === measured) return;
      measured = nativeEvent.layout.width;
      listeners.forEach(listener => listener());
    }
  : undefined;

const subscribe = onChange => {
  const subscription = Dimensions.addEventListener('change', onChange);
  listeners.add(onChange);
  return () => {
    subscription.remove();
    listeners.delete(onChange);
  };
};
const width = () => measured || Dimensions.get('window').width;

/** The window's width, without drawing again when only the text size changes. */
export const useWindowWidth = () => useSyncExternalStore(subscribe, width);

/**
 * How much larger than normal text is. For use as a `key`: React Native 0.85 lays a page
 * out again when the text size changes, but goes back to the old layout, around text of
 * the new size, as soon as anything on the page is drawn again. A new page has no old
 * layout to go back to.
 */
export const useTextScale = () => useSyncExternalStore(subscribe, () => PixelRatio.getFontScale());
