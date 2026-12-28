// The WebView that loads an AO3 page when Cloudflare is in the way
// (main/web/WebviewFetcher.jsx). The WebView is a stand-in that runs the injected
// script against a made-up page.
import React from 'react';
import { act, create } from 'react-test-renderer';

jest.mock('react-native', () => ({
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
  const { forwardRef, useImperativeHandle } = require('react');
  return {
    __esModule: true,
    default: forwardRef((props, ref) => {
      mockWebView.props = props;
      useImperativeHandle(ref, () => ({
        injectJavaScript: script => {
          const { html, challenge, script: src } = mockWebView.page;
          const window = {
            ReactNativeWebView: { postMessage: data => mockWebView.props.onMessage({ nativeEvent: { data } }) },
            ...(challenge ? { _cf_chl_opt: {} } : {}),
          };
          const document = { querySelector: q => (src && q.includes(src) ? {} : null), documentElement: { outerHTML: html } };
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

// The page the WebView has just loaded.
const loads = page =>
  act(async () => {
    mockWebView.page = page;
    if (page.status >= 400) {
      mockWebView.props.onHttpError({ nativeEvent: { statusCode: page.status, description: 'x', url: URL_ } });
    }
    mockWebView.props.onLoadEnd();
  });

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
  await act(async () => jest.advanceTimersByTime(1000));
  expect(first.error).toMatchObject({ name: 'RequestTimeoutError' });
  await act(async () => jest.advanceTimersByTime(59 * 1000));
  expect(second).toEqual({ html: undefined, error: undefined });
  await loads(WORK);
  expect(second.html).toBe(WORK.html);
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
