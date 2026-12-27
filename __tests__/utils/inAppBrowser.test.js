const load = platform => {
  const parts = { openURL: jest.fn(async () => true), browser: { isAvailable: jest.fn(), open: jest.fn() } };
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Platform: platform,
      Dimensions: { get: () => ({ width: 800, height: 1280 }) },
      Linking: { openURL: parts.openURL },
    }));
    jest.doMock('react-native-inappbrowser-reborn', () => ({ __esModule: true, default: parts.browser }));
    parts.used = require('../../main/utils/inAppBrowser').default;
  });
  return parts;
};
afterEach(() => {
  jest.dontMock('react-native');
  jest.dontMock('react-native-inappbrowser-reborn');
});

test('a page opens in the browser of the Mac', async () => {
  const { used, openURL, browser } = load({ OS: 'ios', isPad: true, isMacCatalyst: true });
  expect(await used.isAvailable()).toBe(true);
  await used.open('https://example.org/works/1', { showTitle: true });
  expect(openURL.mock.calls).toEqual([['https://example.org/works/1']]);
  expect(browser.open).not.toHaveBeenCalled();
});

test.each([
  ['an iPhone', { OS: 'ios', isPad: false }],
  ['an iPad', { OS: 'ios', isPad: true, isMacCatalyst: false }],
  ['Android', { OS: 'android' }],
])('%s keeps the browser over the app', (_name, platform) => {
  const { used, browser } = load(platform);
  expect(used).toBe(browser);
});
