import { useSyncExternalStore } from 'react';
import { Dimensions, PixelRatio } from 'react-native';

const subscribe = onChange => {
  const subscription = Dimensions.addEventListener('change', onChange);
  return () => subscription.remove();
};
const width = () => Dimensions.get('window').width;

/** The window's width, without drawing again when only the text size changes. */
export const useWindowWidth = () => useSyncExternalStore(subscribe, width);

/**
 * How much larger than normal text is. For use as a `key`: React Native 0.85 lays a page
 * out again when the text size changes, but goes back to the old layout, around text of
 * the new size, as soon as anything on the page is drawn again. A new page has no old
 * layout to go back to.
 */
export const useTextScale = () => useSyncExternalStore(subscribe, () => PixelRatio.getFontScale());
