import React, { memo, useContext, useMemo } from 'react';
import { AppContext } from '../app';

/**
 * Screens get `currentTheme` in their route params, fixed when they were opened. This
 * gives them the present one, so that an open screen follows a theme change.
 */
export function withLiveTheme(Screen) {
  // The context changes often; the screen is drawn again only for a new route or theme.
  const Inner = memo(Screen);

  return function LiveThemeScreen({ route, ...rest }) {
    const { currentTheme } = useContext(AppContext);
    const themedRoute = useMemo(
      () => ({ ...route, params: { ...route.params, currentTheme } }),
      [route, currentTheme],
    );
    return <Inner {...rest} route={themedRoute} />;
  };
}
