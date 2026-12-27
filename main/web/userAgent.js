// The User-Agent for the app's own requests to AO3 (pages, search suggestions,
// comments, log in, kudos, bookmarks, marked for later; the WebView fallback sends
// the WebView's). It states the real system and names the app, where CO3 claimed to
// be Chrome 91 on Windows on some requests and sent the HTTP library's default on
// the rest. The Mozilla/AppleWebKit/KHTML tokens are the compatibility prefix every
// mobile browser and WebView sends; Cloudflare, in front of AO3, expects them on
// form posts such as the login. No contact URL: Cloudflare scores "(+url)" as a bot.
import { Platform } from 'react-native';
import { co3Version } from '../constant';

export function buildUserAgent({ os, release, isPad = false, isMac = false, appVersion }) {
  const version = String(appVersion || '').replace(/^v/i, '') || '0';
  const app = `Tandem/${version}`;
  const rel = String(release || '').trim();
  if (isMac) {
    // Browsers on a Mac all name this system, whatever version it runs.
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) ${app}`;
  }
  if (os === 'ios') {
    const v = rel.replace(/\./g, '_') || '0';
    const device = isPad ? `iPad; CPU OS ${v}` : `iPhone; CPU iPhone OS ${v}`;
    return `Mozilla/5.0 (${device} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile ${app}`;
  }
  if (os === 'android') {
    return `Mozilla/5.0 (Linux; Android ${rel || '0'}) AppleWebKit/537.36 (KHTML, like Gecko) Mobile ${app}`;
  }
  return `Mozilla/5.0 (${os || 'unknown'}) ${app}`;
}

export const AO3_USER_AGENT = buildUserAgent({
  os: Platform.OS,
  release: Platform.OS === 'android' ? Platform.constants?.Release : Platform.Version,
  isPad: Platform.OS === 'ios' && Platform.isPad === true,
  isMac: Platform.OS === 'ios' && Platform.isMacCatalyst === true,
  appVersion: co3Version,
});
