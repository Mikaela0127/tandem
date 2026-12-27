/* eslint-disable no-new-func -- the page's code is a source string; the test loads it as the WebView would */
jest.mock('../main/downloads/Downloader', () => ({ __esModule: true, getDownloaded: jest.fn(), isDownloaded: jest.fn() }));
jest.mock('../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  Dimensions: { get: () => ({ width: 411, height: 914 }) },
  PixelRatio: { getFontScale: () => 1 },
}));
let mockStored = null;
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => mockStored, mergeItem: async () => {} }));

import { pageThemeJs } from '../main/reader/pageTheme';
import { papers } from '../main/reader/papers';
import { loadReaderSettings, patchReaderSettings } from '../main/reader/readerSettings';
import { createCompleteHtml } from '../main/web/worksScreen/fetchChapter';
import { themes } from '../main/utils/themes';

test('recolours an open page in place', () => {
  const vars = {};
  const links = [{ style: {} }, { style: {} }];
  const document = {
    documentElement: { style: { setProperty: (name, value) => (vars[name] = value) } },
    body: { style: { padding: '20px' } },
    querySelectorAll: selector => (selector === 'a' ? links : []),
  };
  for (const theme of [themes.light, themes.black, themes.dark]) {
    new Function('document', pageThemeJs(theme))(document);
    expect(vars['--input-bg-color']).toBe(theme.inputBackground);
    expect(document.body.style).toEqual({
      padding: '20px',
      backgroundColor: theme.backgroundColor,
      color: theme.textColor,
    });
    expect(vars['--primary-color']).toBe(theme.primaryColor);
    expect(links.map(link => link.style.color)).toEqual(['var(--primary-color)', 'var(--primary-color)']);
  }
});

test('a new page has the same variables, all of them set', async () => {
  const html = await createCompleteHtml('<p>x</p>', '', themes.dark);
  expect(html).toContain(`--bg-color: ${themes.dark.backgroundColor};`);
  expect(html).toContain(`--placeholder-color: ${themes.dark.placeholderColor};`);
  expect(html).not.toMatch(/--[\w-]+: undefined/);
});

test("a new page is on the paper that goes with the app's theme from the start", async () => {
  mockStored = JSON.stringify({ readerPaperLight: 'parchment', readerPaperDark: 'black' });
  loadReaderSettings({ getSettings: async () => ({}) });
  const page = theme => createCompleteHtml('<p>x</p>', '', theme);
  expect(await page(themes.light)).toContain(`--bg-color: ${papers.parchment.backgroundColor};`);
  expect(await page(themes.dark)).toContain(`--bg-color: ${papers.black.backgroundColor};`);
  await patchReaderSettings({ paperLight: 'green' });
  expect(await page(themes.light)).toContain(`--bg-color: ${papers.green.backgroundColor};`);
  // Asked for without a theme, as a page nobody sees.
  expect(await page(null)).not.toContain('--bg-color:');
});
