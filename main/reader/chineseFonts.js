// Which Chinese fonts the pages of this device have: an iPhone may have no serif, and Kai is rare.
// A character drawn in a font that is missing comes out as in the system's. Asked once, of the first
// page that opens.
import { useCallback, useEffect, useState } from 'react';
import { probedFonts } from './typeCss';

const { plain, ...wanted } = probedFonts;

const probeJs = `
    setTimeout(function () {
      function drawn(font) {
        var canvas = document.createElement('canvas');
        canvas.width = canvas.height = 40;
        var context = canvas.getContext('2d');
        context.font = '32px ' + font;
        context.fillText('\\u6c38', 4, 32);
        return canvas.toDataURL();
      }
      var plain = drawn(${JSON.stringify(plain)});
      var found = ${JSON.stringify(wanted)};
      for (var name in found) found[name] = drawn(found[name]) !== plain;
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'fonts', found: found }));
    }, 300);
    true;
`;

let known = null;

/**
 * `{ serif, kai }`, each true if there is such a font with Chinese characters, or null before the
 * first page has answered; and what takes its answer. `page` as in usePageType.js.
 */
export function useChineseFonts(webViewRef, page) {
  const [found, setFound] = useState(known);
  useEffect(() => {
    if (page > 0 && !known) webViewRef.current?.injectJavaScript(probeJs);
  }, [page, webViewRef]);
  const take = useCallback(answer => {
    known = { serif: answer?.serif === true, kai: answer?.kai === true };
    setFound(known);
  }, []);
  return [found, take];
}
