// The WebView that loads an AO3 page when Cloudflare is in the way
// (main/web/WebviewFetcher.jsx). The WebView is a stand-in that runs the injected
// script against a made-up page.
import React from 'react';
import { act, create } from 'react-test-renderer';

const mockBack = [];
jest.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_name, listener) => {
      mockBack.push(listener);
      return { remove: () => mockBack.splice(mockBack.indexOf(listener), 1) };
    },
  },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: s => s, hairlineWidth: 1 },
  Text: 'Text',
  View: 'View',
}));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('@react-native-async-storage/async-storage', () => ({ setItem: jest.fn(async () => {}) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('../../main/utils/tokens', () => ({ radius: {}, dialogShadow: {} }));
jest.mock('../../main/utils/tablet', () => ({ WEB_CONTENT_MODE: 'mobile' }));
jest.mock('../../main/utils/accessibility', () => ({ hiddenFromScreenReader: () => ({}) }));
jest.mock('../../main/utils/keyCommands', () => ({ useKeyCommands: () => {} }));
jest.mock('../../main/web/pauseNotice', () => ({}));

const mockWebView = { props: null, page: null };
jest.mock('react-native-webview', () => {
  const { forwardRef, useEffect, useImperativeHandle } = require('react');
  return {
    __esModule: true,
    default: forwardRef((props, ref) => {
      mockWebView.props = props;
      // Its page goes with it.
      useEffect(() => () => (mockWebView.page = null), []);
      useImperativeHandle(ref, () => ({
        injectJavaScript: script => {
          if (!mockWebView.page) return;
          const { html, challenge, script: src } = mockWebView.page;
          const { url = 'https://archiveofourown.org/works/1', readyState = 'complete' } = mockWebView.page;
          const window = {
            ReactNativeWebView: { postMessage: data => mockWebView.props.onMessage({ nativeEvent: { data } }) },
            ...(challenge ? { _cf_chl_opt: {} } : {}),
          };
          const document = {
            URL: url,
            readyState,
            querySelector: q => (src && q.includes(src) ? {} : null),
            documentElement: { outerHTML: html },
          };
          // eslint-disable-next-line no-new-func
          new Function('window', 'document', 'localStorage', script)(window, document, { getItem: () => null });
        },
      }));
      return null;
    }),
  };
});

import WebviewFetcher, { fetchViaWebView } from '../../main/web/WebviewFetcher';

const URL_ = 'https://archiveofourown.org/works/1';
const CHALLENGE = { status: 403, html: '<html>check</html>', challenge: true };
const WORK = { status: 200, html: '<html>work</html>' };

let tree;
const onChallenge = jest.fn();

beforeEach(async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  onChallenge.mockClear();
  mockWebView.props = null;
  mockWebView.page = null;
  await act(async () => {
    tree = create(<WebviewFetcher theme={{}} onChallenge={onChallenge} />);
  });
});
afterEach(async () => {
  await act(async () => {
    jest.runAllTimers();
    tree.unmount();
  });
  jest.useRealTimers();
});

// The page that is there, while its load goes on.
const comes = page =>
  act(async () => {
    mockWebView.page = page;
    if (page.status >= 400) {
      mockWebView.props.onHttpError({ nativeEvent: { statusCode: page.status, description: 'x', url: URL_ } });
    }
  });
// The page the WebView has just loaded.
const loads = async page => {
  await comes(page);
  await act(async () => mockWebView.props.onLoadEnd());
};

const ask = async options => {
  const outcome = { html: undefined, error: undefined };
  await act(async () => {
    fetchViaWebView(URL_, options).then(
      html => (outcome.html = html),
      error => (outcome.error = error),
    );
  });
  return outcome;
};

const warning = () => tree.root.findByType('Modal').props.visible;
const checkShown = () => onChallenge.mock.calls.at(-1)[0];

test('a page is returned', async () => {
  const outcome = await ask();
  await loads(WORK);
  expect(outcome.html).toBe(WORK.html);
});

test.each([403, 503])("AO3's own %i page is an error, not the page asked for", async status => {
  const outcome = await ask();
  await loads({ status, html: '<html>AO3 is overloaded</html>' });
  expect(outcome.html).toBeUndefined();
  expect(outcome.error).toMatchObject({ name: 'WebViewFetchError', status, response: { status } });
  expect(checkShown()).toBe(false);
});

test('a check is shown, and the page behind it is returned once it is passed', async () => {
  const outcome = await ask();
  await loads(CHALLENGE);
  expect(checkShown()).toBe(true);
  expect(outcome).toEqual({ html: undefined, error: undefined });
  await loads(WORK);
  expect(outcome.html).toBe(WORK.html);
  expect(checkShown()).toBe(false);
});

test('a check passed on a busy AO3 ends with its error', async () => {
  const outcome = await ask();
  await loads(CHALLENGE);
  await loads({ status: 503, html: '<html>AO3 is overloaded</html>' });
  expect(outcome.error).toMatchObject({ status: 503 });
});

const closeNotice = () => act(async () => tree.root.findByType('Modal').props.onRequestClose());

test('the first check is announced once, then shown without another load', async () => {
  const outcome = await ask({ cfWarning: true });
  await loads(CHALLENGE);
  expect(warning()).toBe(true);
  expect(checkShown()).toBe(false);
  const { source } = mockWebView.props;
  await closeNotice();
  expect(warning()).toBe(false);
  expect(checkShown()).toBe(true);
  // The WebView does not load the same address again, so nothing may wait for that.
  expect(mockWebView.props.source).toBe(source);
  await loads(CHALLENGE); // not passed: another check
  expect(warning()).toBe(false);
  expect(checkShown()).toBe(true);
  await loads(WORK);
  expect(outcome.html).toBe(WORK.html);
  expect(checkShown()).toBe(false);
});

test('a check that passes by itself behind the notice: closing it shows nothing', async () => {
  const outcome = await ask({ cfWarning: true });
  await loads(CHALLENGE);
  await loads(WORK);
  expect(outcome.html).toBe(WORK.html);
  await closeNotice();
  expect(warning()).toBe(false);
  expect(checkShown()).toBe(false);
});

test('a check reported again waits for the notice to be closed', async () => {
  await ask({ cfWarning: true });
  await loads(CHALLENGE);
  await loads(CHALLENGE);
  expect(warning()).toBe(true);
  expect(checkShown()).toBe(false);
  await closeNotice();
  expect(checkShown()).toBe(true);
});

test('a check of the next request, met under the open notice, is shown once that is closed', async () => {
  await ask({ cfWarning: true });
  await loads(CHALLENGE);
  await loads(WORK);
  const next = await ask();
  await act(async () => jest.advanceTimersByTime(200));
  await loads(CHALLENGE);
  expect(checkShown()).toBe(false);
  await closeNotice();
  expect(checkShown()).toBe(true);
  await loads(WORK);
  expect(next.html).toBe(WORK.html);
});

test('a late message of a request that has ended shows nothing', async () => {
  const outcome = await ask();
  await loads(CHALLENGE);
  const { onMessage, onError } = mockWebView.props;
  await act(async () => onError({ nativeEvent: { code: -1, description: 'offline', url: URL_ } }));
  expect(outcome.error).toMatchObject({ name: 'WebViewFetchError' });
  await act(async () => onMessage({ nativeEvent: { data: JSON.stringify({ type: 'challenge' }) } }));
  expect(checkShown()).toBe(false);
});

// Whether Android's Back was for the check. Else the page underneath is left.
const pressBack = () => act(async () => [...mockBack].reverse().some(listener => listener()));

test('Back leaves a check: its request ends with words for the page underneath, and the next one is loaded', async () => {
  const outcome = await ask();
  expect(await pressBack()).toBe(false);
  await loads(CHALLENGE);
  const next = await ask();
  expect(await pressBack()).toBe(true);
  expect(outcome.html).toBeUndefined();
  expect(outcome.error.message).toBe('ao3_block_title');
  expect(checkShown()).toBe(false);
  await act(async () => jest.advanceTimersByTime(200));
  expect(await pressBack()).toBe(false);
  await loads(WORK);
  expect(next.html).toBe(WORK.html);
});

test('Back is for the notice before a check while that is open', async () => {
  const outcome = await ask({ cfWarning: true });
  await loads(CHALLENGE);
  expect(await pressBack()).toBe(false);
  expect(outcome.error).toBeUndefined();
  await closeNotice();
  expect(await pressBack()).toBe(true);
  expect(outcome.error).toBeDefined();
});

// The page covers the app then, and answers no tap: on an iPhone there would be no way back.
describe.each(['onRenderProcessGone', 'onContentProcessDidTerminate'])('a page whose process the system has ended (%s)', event => {
  const ends = () => act(async () => mockWebView.props[event]({ nativeEvent: {} }));

  test('ends its request, and the next one is loaded', async () => {
    const outcome = await ask();
    await loads(CHALLENGE);
    const next = await ask();
    await ends();
    expect(outcome.error).toMatchObject({ name: 'WebViewFetchError', url: URL_ });
    expect(checkShown()).toBe(false);
    await act(async () => jest.advanceTimersByTime(200));
    await loads(WORK);
    expect(next.html).toBe(WORK.html);
  });

  test('behind the notice: closing it shows nothing', async () => {
    const outcome = await ask({ cfWarning: true });
    await loads(CHALLENGE);
    await ends();
    expect(outcome.error).toMatchObject({ name: 'WebViewFetchError' });
    await closeNotice();
    expect(checkShown()).toBe(false);
  });
});

// Android's web view waits for ever, and all other requests behind it.
test('a page that does not come is given up after a minute, each with a time of its own', async () => {
  const first = await ask();
  const second = await ask();
  await act(async () => jest.advanceTimersByTime(59 * 1000));
  expect(first.error).toBeUndefined();
  await act(async () => jest.advanceTimersByTime(3 * 1000));
  expect(first.error).toMatchObject({ name: 'RequestTimeoutError' });
  await act(async () => jest.advanceTimersByTime(59 * 1000));
  expect(second).toEqual({ html: undefined, error: undefined });
  await loads(WORK);
  expect(second.html).toBe(WORK.html);
});

// While the app still reads a page nothing is drawn, and the next request can begin before that.
test('the page of the request before is not taken for one that does not come', async () => {
  const first = await ask();
  const next = await ask();
  await act(async () => {
    mockWebView.page = WORK;
    mockWebView.props.onLoadEnd();
    jest.advanceTimersByTime(150);
  });
  expect(first.html).toBe(WORK.html);
  await act(async () => jest.advanceTimersByTime(62 * 1000));
  expect(next.html).toBeUndefined();
  expect(next.error).toMatchObject({ name: 'RequestTimeoutError' });
});

test.each([
  ['a page that is still coming in', { ...WORK, readyState: 'loading' }],
  ['the empty page from before the answer', { html: '<html></html>', url: 'about:blank' }],
])('%s is given up as well', async (_, page) => {
  const outcome = await ask();
  await comes(page);
  await act(async () => jest.advanceTimersByTime(62 * 1000));
  expect(outcome.html).toBeUndefined();
  expect(outcome.error).toMatchObject({ name: 'RequestTimeoutError' });
});

// The load of a page ends only after that of its pictures, and the host of one may not answer.
describe('a page that is there, but for a picture', () => {
  test('is returned after a minute', async () => {
    const outcome = await ask();
    await comes({ ...WORK, readyState: 'interactive' });
    await act(async () => jest.advanceTimersByTime(62 * 1000));
    expect(outcome.html).toBe(WORK.html);
  });

  test.each([404, 503])('is an error if it came with %i', async status => {
    const outcome = await ask();
    await comes({ status, html: '<html>no work</html>', readyState: 'interactive' });
    await act(async () => jest.advanceTimersByTime(62 * 1000));
    expect(outcome.html).toBeUndefined();
    expect(outcome.error).toMatchObject({ name: 'WebViewFetchError', status });
  });

  test('is shown if it is a check, for as long as the reader needs, and the page behind it is returned', async () => {
    const outcome = await ask();
    await comes({ ...CHALLENGE, readyState: 'interactive' });
    await act(async () => jest.advanceTimersByTime(60 * 60 * 1000));
    expect(outcome.error).toBeUndefined();
    expect(checkShown()).toBe(true);
    await loads(WORK);
    expect(outcome.html).toBe(WORK.html);
  });
});

test("AO3's own error page is no work either if its load ends just before it is given up", async () => {
  const outcome = await ask();
  const page = { status: 503, html: '<html>AO3 is overloaded</html>' };
  await comes({ ...page, readyState: 'loading' });
  await act(async () => jest.advanceTimersByTime(61 * 1000));
  mockWebView.page = page;
  await act(async () => mockWebView.props.onLoadEnd());
  expect(outcome.html).toBeUndefined();
  expect(outcome.error).toMatchObject({ status: 503 });
});

test('the status of a check that has passed before its load ended is not that of the page behind it', async () => {
  const outcome = await ask();
  await comes(CHALLENGE);
  mockWebView.page = { ...WORK, readyState: 'loading' };
  await act(async () => mockWebView.props.onLoadEnd());
  await loads(WORK);
  expect(outcome.html).toBe(WORK.html);
});

test('the last word of a check does not hide the error of the page behind it', async () => {
  const outcome = await ask();
  await loads(CHALLENGE);
  await comes({ status: 503, html: '<html>AO3 is overloaded</html>' });
  await act(async () => mockWebView.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'challenge' }) } }));
  await act(async () => mockWebView.props.onLoadEnd());
  expect(outcome.html).toBeUndefined();
  expect(outcome.error).toMatchObject({ status: 503 });
});

test('a check has all the time that the reader needs', async () => {
  const outcome = await ask();
  await loads(CHALLENGE);
  await act(async () => jest.advanceTimersByTime(60 * 60 * 1000));
  expect(outcome.error).toBeUndefined();
  expect(checkShown()).toBe(true);
  await loads(WORK);
  expect(outcome.html).toBe(WORK.html);
});

test.each(['cdn-cgi/challenge-platform', 'challenges.cloudflare.com'])('a check is known by its script %s', async src => {
  await ask();
  await loads({ status: 503, html: '', script: src });
  expect(checkShown()).toBe(true);
});
