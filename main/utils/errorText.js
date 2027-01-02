// What an error is called on a screen. Those of the network and of the system are in English, or in the
// language of the phone, and some have the whole address of the page.

// Errors that the app makes with words of its own for the reader.
const OWN_WORDS = [
  'ao3_page_unknown',
  'ao3_block_title',
  'account_name_needed',
  'screen_bookmarks_error_not_logged_in',
  'screen_read_later_error_not_logged_in',
];

const TIMEOUTS = ['TimeoutError', 'RequestTimeoutError'];
// React Native's fetch, and Java where react-native-fs loads a file. Only as the message begins: it can go on with a
// path, which has the title of a work.
const NO_CONNECTION =
  /^(?:Network request (?:failed|timed out)|Unable to resolve host|failed to connect|timeout$|(?:read|connect|SSL handshake) timed out|(?:Software caused )?connection (?:reset|closed|abort)|Socket closed|unexpected end of stream)/i;
// react-native-fs on iOS.
const IOS_NETWORK = /^ENSURLERRORDOMAIN/;

const gotNoAnswer = ({ name, code, message }) =>
  TIMEOUTS.includes(name) || IOS_NETWORK.test(code) || NO_CONNECTION.test(message);

const ADDRESS = /https?:\/\/\S+/gi;
// A file that is saved has the title of the work as its name. Titles have spaces and signs, so all goes from the folder or
// the quotation mark before the first name to the ending of the last. An apostrophe within a word is none.
const FILES =
  /((?<![a-z])['‘]|["“”„«»「『]|(?:file:\/\/)?\/).*\.(?:azw3|epub|html|mobi|pdf)(?:\.tandem-[\d-]+\.(?:partial|previous))?/is;
const withoutNames = message =>
  message.replace(ADDRESS, '…').replace(FILES, (_names, before) => (before.endsWith('/') ? '…' : `${before}…`));

/** `text` is for the reader; `detail` is the error itself without the names in it, where the text does not say what it was. */
export function errorText(error, t) {
  const message = error?.message ?? (typeof error === 'string' ? error : '');
  if (message && OWN_WORDS.some(key => message === t(key))) return { text: message };
  if (error?.retryAt) {
    return { text: t('ao3_rate_limited_body', { minutes: Math.max(1, Math.ceil((error.retryAt - Date.now()) / 60000)) }) };
  }
  const statusCode = error?.status ?? error?.response?.status;
  if (statusCode >= 100) return { text: t('screen_work_toast_download_failed_sub', { statusCode }) };
  // The WebView gives the system's own code where no answer came, and those of the network are below zero.
  if (statusCode < 0) return { text: t('ao3_no_answer') };
  if (message && gotNoAnswer({ name: error.name, code: error.code, message })) return { text: t('ao3_no_answer') };
  const text = t('translation_advice_unknown');
  return message ? { text, detail: withoutNames(message) } : { text };
}
