import { useEffect } from 'react';
import { useFontInPage } from './fontFile';
import { pageTypeCss, typeCssJs } from './typeCss';

/**
 * Keeps the open page in `webViewRef` in the reader's text settings, and returns their CSS. `page`
 * is another number for every page that has loaded there, 0 before the first.
 */
export function usePageType(webViewRef, page, settings, textScale) {
  const css = pageTypeCss(settings, textScale);
  useEffect(() => {
    if (page > 0) webViewRef.current?.injectJavaScript(typeCssJs(css));
  }, [css, page, webViewRef]);
  useFontInPage(webViewRef, page, settings);
  return css;
}
