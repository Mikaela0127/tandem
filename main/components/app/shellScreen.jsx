import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IS_ANDROID_TABLET, IS_TABLET } from '../../utils/tablet';
import { ShellInset, useShell } from '../../utils/shell';
import { WindowInsets } from '../../utils/windowInsets';

// The text has the window for itself.
export const COVERS_SIDEBAR = ['Reader'];

/**
 * Keeps the room of the sidebar free at the left of a page. The sidebar itself lies over
 * the navigation, so it stays in place while pages slide, and a page is never opened anew
 * when the sidebar folds.
 *
 * On an Android tablet the camera can lie at the left or right edge (all zero on an iPad).
 * A page keeps clear of it by itself, as on a phone held sideways, and the sidebar is
 * wider by as much.
 */
const ShellScreen = ({ route, children }) => {
  const { inset } = useShell();
  const insets = useSafeAreaInsets();
  const sidebar = COVERS_SIDEBAR.includes(route.name) ? 0 : inset;
  return (
    <ShellInset.Provider value={sidebar + insets.left + insets.right}>
      <WindowInsets.Provider value={IS_ANDROID_TABLET ? insets : null}>
        <View style={{ flex: 1, paddingLeft: sidebar }}>{children}</View>
      </WindowInsets.Provider>
    </ShellInset.Provider>
  );
};

/** For `screenLayout`. Phones keep their pages as they are. */
export const shellScreenLayout = IS_TABLET ? props => <ShellScreen {...props} /> : undefined;
