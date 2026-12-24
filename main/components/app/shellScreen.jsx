import React from 'react';
import { View } from 'react-native';
import { IS_TABLET } from '../../utils/tablet';
import { ShellInset, useShell } from '../../utils/shell';

// The text has the window for itself.
export const COVERS_SIDEBAR = ['Reader'];

/**
 * Keeps the room of the sidebar free at the left of a page. The sidebar itself lies over
 * the navigation, so it stays in place while pages slide, and a page is never opened anew
 * when the sidebar folds.
 */
const ShellScreen = ({ route, children }) => {
  const { inset } = useShell();
  const room = COVERS_SIDEBAR.includes(route.name) ? 0 : inset;
  return (
    <ShellInset.Provider value={room}>
      <View style={{ flex: 1, paddingLeft: room }}>{children}</View>
    </ShellInset.Provider>
  );
};

/** For `screenLayout`. Phones and Android keep their pages as they are. */
export const shellScreenLayout = IS_TABLET ? props => <ShellScreen {...props} /> : undefined;
