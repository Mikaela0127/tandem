// What a reader is told of an error: in the language of the app.
import { errorText } from '../../main/utils/errorText';
import { RateLimitedError, RequestTimeoutError } from '../../main/web/ao3Pace';

const t = (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key);
const told = error => errorText(error, t);
const URL = 'https://archiveofourown.org/users/someone/bookmarks?page=1';
const make = (message, fields) => Object.assign(new Error(message), fields);
// As WebviewFetcher.jsx gives the system's own error.
const webView = (code, words) =>
  make(`${code} ${words}`, { name: 'WebViewFetchError', status: code, statusText: words, response: { status: code } });

test.each([
  ['no connection', new TypeError('Network request failed')],
  ['the time limit of ky', make(`Request timed out: GET ${URL}`, { name: 'TimeoutError' })],
  ['the one of the app', new RequestTimeoutError(URL)],
  ['a file on iOS, which says it in the language of the phone', make('La connexion Internet semble interrompue.', { code: 'ENSURLERRORDOMAIN-1009' })],
  ['a file on Android', make('Unable to resolve host "archiveofourown.org": No address associated with hostname', { code: 'EUNSPECIFIED' })],
  ['a file on Android, with a slow network', make('failed to connect to archiveofourown.org/104.0.0.1 (port 443) from /10.0.0.2 (port 1) after 5000ms')],
  ['a file on Android that breaks off', make('Software caused connection abort')],
  ['or stops coming', make('timeout')],
  ['a page in the WebView on Android', webView(-2, 'net::ERR_INTERNET_DISCONNECTED')],
  ['or one that is too slow', webView(-8, 'net::ERR_TIMED_OUT')],
  ['a page in the WebView on iOS', webView(-1009, 'La connexion Internet semble interrompue.')],
])('AO3 did not answer: %s', (_name, error) => {
  expect(told(error)).toEqual({ text: 'ao3_no_answer' });
});

test.each([
  ['of ky', make(`Request failed with status code 502 Bad Gateway: GET ${URL}`, { response: { status: 502 } })],
  ['of the WebView', make('502 Bad Gateway', { status: 502, response: { status: 502 } })],
  ['of a file', make('HTTP 502', { status: 502 })],
])('the status of the server, without the address: %s', (_name, error) => {
  expect(told(error)).toEqual({ text: 'screen_work_toast_download_failed_sub {"statusCode":502}' });
});

test('a page that the WebView lost is no answer of the server', () => {
  expect(told(webView(0, 'The page has ended'))).toEqual({ text: 'translation_advice_unknown', detail: '0 The page has ended' });
});

test('a pause, with the minutes that are left now', () => {
  expect(told(new RateLimitedError(Date.now() + 5 * 60000, URL))).toEqual({ text: 'ao3_rate_limited_body {"minutes":5}' });
  expect(told(new RateLimitedError(Date.now() - 1, URL))).toEqual({ text: 'ao3_rate_limited_body {"minutes":1}' });
});

test.each([
  'ao3_page_unknown',
  'ao3_block_title',
  'account_name_needed',
  'screen_bookmarks_error_not_logged_in',
  'screen_read_later_error_not_logged_in',
])('what the app itself says stays as it is: %s', key => {
  expect(told(new Error(key))).toEqual({ text: key });
  expect(told({ message: key })).toEqual({ text: key });
});

test('of any other the reader gets a sentence, and the error under it for a report', () => {
  expect(told(make('write failed: ENOSPC (No space left on device)'))).toEqual({
    text: 'translation_advice_unknown',
    detail: 'write failed: ENOSPC (No space left on device)',
  });
  // The title of a work does not say what went wrong.
  const path = "ENOENT: no such file or directory, open '/caches/Connection reset, timeout (7).epub'";
  expect(told(make(path, { code: 'ENOENT' }))).toEqual({
    text: 'translation_advice_unknown',
    detail: "ENOENT: no such file or directory, open '…'",
  });
  expect(told('broken')).toEqual({ text: 'translation_advice_unknown', detail: 'broken' });
  for (const nothing of [new Error(), {}, null, undefined]) expect(told(nothing)).toEqual({ text: 'translation_advice_unknown' });
});

// exportWork.js names the file after the work.
test.each([
  [
    '/storage/emulated/0/Download/My “Tea”_ it\'s Mr. Milk (123).epub.tandem-1767225600000-1.partial: open failed: EPERM (Operation not permitted)',
    '…: open failed: EPERM (Operation not permitted)',
  ],
  [
    "Failed to copy '/data/user/0/app/cache/export-123-1-1.pdf' to /storage/emulated/0/Download/It's Mr. Tea (123).pdf (write failed: ENOSPC (No space left on device))",
    "Failed to copy '… (write failed: ENOSPC (No space left on device))",
  ],
  ['The file “It’s Mr. Tea (123).epub” couldn’t be saved because there isn’t enough space.', 'The file “…” couldn’t be saved because there isn’t enough space.'],
  ["It couldn't be moved to 'Tea (123).azw3'.", "It couldn't be moved to '…'."],
  ['Le fichier « Tea (123).mobi » n’existe pas.', 'Le fichier «… » n’existe pas.'],
  ['“export-123-1-1.html” couldn’t be moved because “Tea (123).html” already exists.', '“…” already exists.'],
  ['No Activity found to handle Intent { dat=https://e.example/someone/… flg=0x10 }', 'No Activity found to handle Intent { dat=… flg=0x10 }'],
  ['near "FROM": syntax error, 1/2 done', 'near "FROM": syntax error, 1/2 done'],
])('the error under it names no work, file or address: %s', (message, detail) => {
  expect(told(make(message))).toEqual({ text: 'translation_advice_unknown', detail });
});
