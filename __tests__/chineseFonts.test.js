/* eslint-disable no-new-func -- the page's code is a source string; the test runs it as the WebView would */
// Which Chinese fonts a device has: the first page that opens is asked, and no other.
import React from 'react';
import { act, create } from 'react-test-renderer';

global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Dimensions: { get: () => ({ width: 402, height: 874 }) },
}));

// A page of a device with these fonts for Chinese: a character comes out in the first one of a list
// that is there, and at last in the system's.
function pageOn(fonts, answers) {
  const document = {
    createElement: () => {
      const context = { fillText: () => {} };
      const list = () => context.font.replace(/^\d+px /, '').split(',').map(name => name.trim().replaceAll("'", ''));
      return { getContext: () => context, toDataURL: () => list().find(name => fonts.includes(name)) ?? 'system' };
    },
  };
  const window = { ReactNativeWebView: { postMessage: message => answers.push(JSON.parse(message)) } };
  return { injectJavaScript: jest.fn(js => new Function('window', 'document', 'setTimeout', js)(window, document, run => run())) };
}

async function ask(fonts) {
  jest.resetModules();
  jest.doMock('react', () => React);
  const { useChineseFonts } = require('../main/reader/chineseFonts');
  const answers = [];
  const web = { current: pageOn(fonts, answers) };
  const seen = {};
  const Reader = ({ page }) => {
    [seen.found, seen.take] = useChineseFonts(web, page);
    return null;
  };
  let tree;
  const show = page =>
    act(async () => {
      if (tree) tree.update(<Reader page={page} />);
      else tree = create(<Reader page={page} />);
    });
  await show(0);
  expect(web.current.injectJavaScript).not.toHaveBeenCalled();
  expect(seen.found).toBeNull();
  await show(1);
  expect(answers).toEqual([{ type: 'fonts', found: expect.any(Object) }]);
  await act(async () => seen.take(answers[0].found));
  await show(2);
  expect(web.current.injectJavaScript).toHaveBeenCalledTimes(1);
  return seen;
}

test('an iPhone may have none, Android a serif, a Mac both', async () => {
  expect((await ask([])).found).toEqual({ serif: false, kai: false });
  expect((await ask(['serif'])).found).toEqual({ serif: true, kai: false });
  expect((await ask(['Songti SC', 'Kaiti SC'])).found).toEqual({ serif: true, kai: true });
  expect((await ask(['Kaiti TC'])).found).toEqual({ serif: false, kai: true });
});

test('an answer that says nothing counts as none', async () => {
  const seen = await ask(['Songti SC']);
  await act(async () => seen.take(undefined));
  expect(seen.found).toEqual({ serif: false, kai: false });
});
