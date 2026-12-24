import React, { useMemo } from 'react';
import { View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { IS_TABLET } from '../../utils/tablet';
import { ShellInset, useShell } from '../../utils/shell';

// The text has the window for itself.
export const COVERS_SIDEBAR = ['Reader'];

/**
 * Keeps the room of the sidebar free at the left of a page. The sidebar itself lies over
 * the navigation, so it stays in place while pages slide, and a page is never opened anew
 * when the sidebar folds.
 *
 * On an Android tablet the camera can lie at the left or right edge (all zero on an iPad).
 * At the left it is the sidebar that keeps clear of it, where there is one.
 */
const ShellScreen = ({ route, children }) => {
  const { inset } = useShell();
  const insets = useSafeAreaInsets();
  const sidebar = COVERS_SIDEBAR.includes(route.name) ? 0 : inset;
  const pageInsets = useMemo(() => (sidebar ? { ...insets, left: 0 } : insets), [insets, sidebar]);
  return (
    <ShellInset.Provider value={sidebar + insets.left + insets.right}>
      <SafeAreaInsetsContext.Provider value={pageInsets}>
        <View style={{ flex: 1, paddingLeft: sidebar && sidebar + insets.left }}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </ShellInset.Provider>
  );
};

/** For `screenLayout`. Phones keep their pages as they are. */
export const shellScreenLayout = IS_TABLET ? props => <ShellScreen {...props} /> : undefined;
