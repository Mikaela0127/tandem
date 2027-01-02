// The web view for AO3's pages while there are checks for bots (main/web/WebviewFetcher.jsx), in many orders of its
// events. On Android the word that the load of a page has ended can come when the next page has answered already, a
// script runs in whatever page is there by then, and the app can be slow to hear of any of it. The orders are made up
// from a number, so each can be played again.
import React from 'react';
import { act, create } from 'react-test-renderer';

jest.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: () => {} }) },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: s => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaListener: 'SafeAreaListener' }));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('@react-native-async-storage/async-storage', () => ({ setItem: async () => {} }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('../../main/utils/tokens', () => ({ radius: {}, dialogShadow: {} }));
jest.mock('../../main/utils/tablet', () => ({}));
jest.mock('../../main/utils/accessibility', () => ({ hiddenFromScreenReader: () => ({}) }));
jest.mock('../../main/utils/keyCommands', () => ({ useKeyCommands: () => {} }));
jest.mock('../../main/web/pauseNotice', () => ({}));

const mockSystem = { view: null };
jest.mock('react-native-webview', () => {
  const { forwardRef, useEffect, useImperativeHandle, useRef } = require('react');
  return {
    __esModule: true,
    default: forwardRef((props, ref) => {
      const view = useRef(null);
      view.current ??= mockSystem.view(props.source.uri);
      view.current.props = props;
      useImperativeHandle(ref, () => ({ injectJavaScript: script => view.current.run(script) }));
      useEffect(() => () => (view.current.isGone = true), []);
      return null;
    }),
  };
});

import WebviewFetcher, { fetchViaWebView } from '../../main/web/WebviewFetcher';

// mulberry32
const numbers = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function systemOf(random) {
  const upTo = ms => Math.floor(random() * ms);
  const sent = {};
  const view = address => {
    const it = { isGone: false, page: { url: 'about:blank', readyState: 'complete', html: '<html></html>' } };
    // To the app, and from it: each in its order, each at its own pace.
    const lane = () => {
      let last = 0;
      return go => {
        last = Math.max(last, Date.now() + upTo(random() < 0.2 ? 400 : 30));
        setTimeout(go, last - Date.now());
      };
    };
    const toApp = lane();
    const messages = lane();
    const fromApp = lane();
    const tell = (name, nativeEvent, by = toApp) => by(() => !it.isGone && it.props[name]({ nativeEvent }));
    it.run = script => fromApp(() => {
      if (it.isGone) return;
      const { page } = it;
      const window = {
        ReactNativeWebView: { postMessage: data => tell('onMessage', { data }, messages) },
        ...(page.isCheck && { _cf_chl_opt: {} }),
        // Android's web view 109 and later
        performance: { getEntriesByType: () => [process.env.OLD_WEB_VIEW ? {} : { responseStatus: page.status }] },
      };
      const document = { URL: page.url, readyState: page.readyState, querySelector: () => null, documentElement: { outerHTML: page.html } };
      // eslint-disable-next-line no-new-func
      new Function('window', 'document', 'localStorage', script)(window, document, { getItem: () => null });
    });

    const answers = page => page.status >= 400 && tell('onHttpError', { statusCode: page.status, description: '', url: page.url });
    const ends = page => tell('onLoadEnd', { url: page.url });
    const wait = ms => new Promise(resolve => { setTimeout(resolve, upTo(ms)); });
    (async () => {
      const status = [200, 200, 403, 503, 404][upTo(5)];
      const last = { url: address, status, html: `<html>${address} ${status}</html>`, readyState: 'loading' };
      sent[address] = last;
      await wait(100);
      let left = null;
      if (random() < 0.7) {
        const check = { url: address, status: random() < 0.5 ? 403 : 503, isCheck: true, html: '<html>check</html>', readyState: 'loading' };
        answers(check);
        await wait(20);
        it.page = check;
        await wait(300);
        check.readyState = 'interactive';
        // It can be passed before its load has ended. That ends at some time while the next page comes.
        if (random() < 0.5) {
          await wait(200);
          check.readyState = 'complete';
          ends(check);
          await wait(2000);
        } else {
          left = upTo(3);
        }
      }
      if (left === 0) ends(it.page);
      await wait(200);
      answers(last);
      if (left === 1) ends(it.page);
      await wait(20);
      const before = it.page;
      // A page of the web view's own, whose end is told at once.
      if (status >= 500 && random() < 0.3) {
        it.page = { url: 'chrome-error://chromewebdata/', readyState: 'loading', html: '<html>HTTP ERROR</html>' };
        ends(last);
        return;
      }
      it.page = last;
      if (left === 2) ends(before);
      await wait(300);
      last.readyState = 'complete';
      ends(last);
      // The load of a page can end more than once.
      if (random() < 0.3) ends(last);
    })();
    return it;
  };
  return { view, sent };
}

/**
 * What became of four requests: how many were answered by a page that was not theirs, how many lost their own, and how
 * many of AO3's errors were told as if nothing had come.
 */
async function play(seed) {
  const random = numbers(seed);
  const system = systemOf(random);
  mockSystem.view = system.view;
  let tree;
  await act(async () => {
    tree = create(<WebviewFetcher theme={{}} onChallenge={() => {}} />);
  });
  const outcomes = [1, 2, 3, 4].map(n => ({ address: `https://archiveofourown.org/works/${n}` }));
  await act(async () => {
    for (const outcome of outcomes) {
      fetchViaWebView(outcome.address).then(html => (outcome.html = html), error => (outcome.error = error));
    }
  });
  for (let i = 0; i < 4000 && outcomes.some(({ html, error }) => !html && !error); i += 1) {
    // The app draws only once it has nothing else to do, which can take a while.
    // eslint-disable-next-line no-loop-func
    await act(async () => { await jest.advanceTimersByTimeAsync(random() < 0.1 ? 250 : 40); });
  }
  await act(async () => {
    // Else the next request would still go to this one.
    jest.runOnlyPendingTimers();
    tree.unmount();
  });
  const wrong = { foreign: 0, lost: 0, silent: 0 };
  for (const { address, html, error } of outcomes) {
    // None: it was answered before its page was asked for.
    const own = system.sent[address];
    if (html && (own?.status !== 200 || html !== own.html)) wrong.foreign += 1;
    if ((!own || own.status === 200) && !html) wrong.lost += 1;
    if (own?.status >= 400 && !(error?.status >= 400)) wrong.silent += 1;
  }
  return wrong;
}

test('in no order an error page or the page of another request is taken for the answer', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  const all = { foreign: 0, lost: 0, silent: 0 };
  for (let seed = 1; seed <= (Number(process.env.ORDERS) || 150); seed += 1) {
    const wrong = await play(seed);
    for (const key of Object.keys(all)) all[key] += wrong[key];
  }
  jest.useRealTimers();
  expect(all).toEqual({ foreign: 0, lost: 0, silent: 0 });
}, 600000);
