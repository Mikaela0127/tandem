import { createContext, useContext } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * The insets of the whole window, where a page has a part of it only (More, on a tablet).
 * Set on Android tablets.
 */
export const WindowInsets = createContext(null);

/** For what lies in a Modal over the whole window. Elsewhere those of the page. */
export function useWindowInsets() {
  const page = useSafeAreaInsets();
  return useContext(WindowInsets) ?? page;
}
