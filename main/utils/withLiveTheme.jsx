import React, { memo, useContext, useMemo } from 'react';
import { AppContext } from '../app';
import { useTextScale } from './windowSize';

/**
 * Screens get `currentTheme` in their route params, fixed when they were opened. This
 * gives them the present one, and the settings behind it, so that an open screen follows
 * a change made in the menu or the sidebar. They get
 * `openTagSearch` here as well, so that tags work wherever a screen was opened from.
 *
 * A change of the text size opens the screen anew (see useTextScale). `keepsState`: not
 * this one, it would lose what the reader typed or where they are.
 */
export function withLiveTheme(Screen, { keepsState = false } = {}) {
  // The context changes often; the screen is drawn again only for a new route or theme;
  // `openTagSearch` is one function for the life of the app.
  const Inner = memo(Screen);

  return function LiveThemeScreen({ route, ...rest }) {
    const { currentTheme, theme, viewMode, openTagSearch } = useContext(AppContext);
    const textScale = useTextScale();
    const themedRoute = useMemo(
      () => ({ ...route, params: { ...route.params, currentTheme, theme, viewMode, openTagSearch } }),
      [route, currentTheme, theme, viewMode, openTagSearch],
    );
    return <Inner key={keepsState ? undefined : textScale} {...rest} route={themedRoute} />;
  };
}
