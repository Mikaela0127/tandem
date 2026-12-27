// The notice that AO3 asked for a pause (HTTP 429). ao3Pace calls it through
// `onBlocked` when a request's own 429 starts a pause; such a RateLimitedError
// carries `startedPause`, so a screen catching it knows the notice was shown.
import Toast from 'react-native-toast-message';
import i18n from 'i18next';

// Several requests refused together (a search sends six) show one notice.
const COALESCE_MS = 2000;
let lastShown = -Infinity;

/** What a reader is told about a pause until `retryAt`. */
export const pauseText = retryAt => ({
  title: i18n.t('ao3_rate_limited_title'),
  body: i18n.t('ao3_rate_limited_body', { minutes: Math.max(1, Math.ceil((retryAt - Date.now()) / 60000)) }),
});

export function showPauseNotice(retryAt) {
  const t = Date.now();
  // A clock set back (t < lastShown) does not silence notices.
  if (t >= lastShown && t - lastShown < COALESCE_MS) return;
  lastShown = t;
  const { title, body } = pauseText(retryAt);
  Toast.show({ type: 'info', text1: title, text2: body });
}

// For a screen that caught a RateLimitedError: shows the notice unless the pause
// began with this request (then it was shown already).
export function noticeUnlessShown(error) {
  if (!error?.startedPause) showPauseNotice(error.retryAt);
}
