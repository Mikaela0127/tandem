import React, { memo, useContext, useMemo } from 'react';
import { AppContext } from '../app';

/**
 * Screens get `currentTheme` in their route params, fixed when they were opened. This
 * gives them the present one, so that an open screen follows a theme change. They get
 * `openTagSearch` here as well, so that tags work wherever a screen was opened from.
 */
export function withLiveTheme(Screen) {
  // The context changes often; the screen is drawn again only for a new route or theme;
  // `openTagSearch` is one function for the life of the app.
  const Inner = memo(Screen);

  return function LiveThemeScreen({ route, ...rest }) {
    const { currentTheme, openTagSearch } = useContext(AppContext);
    const themedRoute = useMemo(
      () => ({ ...route, params: { ...route.params, currentTheme, openTagSearch } }),
      [route, currentTheme, openTagSearch],
    );
    return <Inner {...rest} route={themedRoute} />;
  };
}
