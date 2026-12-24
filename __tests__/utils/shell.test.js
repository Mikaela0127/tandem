const IPAD = { OS: 'ios', isPad: true };

const ANDROID = { OS: 'android' };
const TABLET_SCREEN = { width: 1280, height: 800 };
const PHONE_SCREEN = { width: 914, height: 411 };

const load = (platform, window = { width: 1376, height: 1032 }, saved = null, screen = TABLET_SCREEN) => {
  const storage = { getItem: jest.fn(async () => saved), setItem: jest.fn(async () => {}) };
  let shell;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Platform: platform,
      Dimensions: { get: which => (which === 'screen' ? screen : window), addEventListener: () => ({ remove: () => {} }) },
      PixelRatio: { getFontScale: () => 1 },
    }));
    jest.doMock('@react-native-async-storage/async-storage', () => storage);
    jest.doMock('react', () => ({
      ...jest.requireActual('react'),
      useSyncExternalStore: (_subscribe, read) => read(),
      useContext: context => context._currentValue,
    }));
    shell = require('../../main/utils/shell');
  });
  return { ...shell, storage };
};
afterEach(() => {
  jest.dontMock('react-native');
  jest.dontMock('react');
  jest.dontMock('@react-native-async-storage/async-storage');
});

test.each([
  ['mini, upright', 744, 'rail'],
  ['mini, sideways', 1133, 'full'],
  ['11 inch, upright', 834, 'rail'],
  ['11 inch, sideways', 1210, 'full'],
  ['13 inch, upright', 1032, 'full'],
  ['13 inch, sideways', 1376, 'full'],
  ['half of a 13 inch', 682, 'bar'],
  ['the smallest window', 375, 'bar'],
])('the frame of an iPad window: %s', (_name, width, kind) => {
  expect(load(IPAD, { width, height: 1000 }).useShell().kind).toBe(kind);
});

test.each([
  ['11 inch, sideways', 1280, 'full'],
  ['11 inch, upright', 800, 'rail'],
  ['8 inch, sideways', 960, 'rail'],
  ['8 inch, upright', 600, 'bar'],
  ['half of the screen', 632, 'bar'],
  ['a third of the screen', 411, 'bar'],
])('the frame of an Android tablet window: %s', (_name, width, kind) => {
  expect(load(ANDROID, { width, height: 800 }).useShell().kind).toBe(kind);
});

test('a phone keeps the bar, however wide', () => {
  for (const platform of [{ OS: 'ios', isPad: false }, ANDROID]) {
    const { useShell, useContentWidth } = load(platform, { width: 1376, height: 1000 }, null, PHONE_SCREEN);
    expect(useShell()).toMatchObject({ kind: 'bar', inset: 0 });
    expect(useContentWidth()).toBe(1376);
  }
});

test('the reader folds or hides it, but not into a window without the room', () => {
  const { shellLayout, RAIL_WIDTH } = load(IPAD);
  expect(shellLayout(1376, 1, 'rail')).toMatchObject({ kind: 'rail', inset: RAIL_WIDTH });
  expect(shellLayout(1376, 1, 'hidden')).toMatchObject({ kind: 'hidden', inset: 0 });
  expect(shellLayout(834, 1, 'hidden').kind).toBe('hidden');
  expect(shellLayout(834, 1, 'full').kind).toBe('rail');
  for (const choice of ['full', 'rail', 'hidden']) expect(shellLayout(699, 1, choice).kind).toBe('bar');
});

test('a page beside it is never narrower than a phone, at any width and text size', () => {
  const { shellLayout } = load(IPAD);
  for (let scale = 0.8; scale <= 3; scale += 0.1) {
    let last = 'bar';
    let changes = 0;
    for (let width = 320; width <= 1600; width += 1) {
      const { kind, inset } = shellLayout(width, scale);
      expect(width - inset).toBeGreaterThanOrEqual(Math.min(width, 628));
      if (kind !== last) changes += 1;
      last = kind;
    }
    // Growing, a window passes from the bar to the icons to the whole, and never back.
    expect(changes).toBeLessThanOrEqual(2);
  }
});

test('the choice is remembered, and read again at the next start', async () => {
  const first = load(IPAD);
  first.setSidebar('rail');
  expect(first.useShell().kind).toBe('rail');
  expect(first.storage.setItem).toHaveBeenCalledWith('tabletSidebar', 'rail');

  const next = load(IPAD, undefined, 'hidden');
  expect(next.useShell().kind).toBe('full');
  await next.loadSidebar();
  expect(next.useShell().kind).toBe('hidden');
});

test('hidden, it comes back at the next start in the form it had', async () => {
  const first = load(IPAD);
  first.setSidebar('rail');
  first.showSidebar(false);
  expect(first.storage.setItem).toHaveBeenLastCalledWith('tabletSidebar', 'hidden rail');

  const next = load(IPAD, undefined, 'hidden rail');
  await next.loadSidebar();
  expect(next.useShell().kind).toBe('hidden');
  next.showSidebar(true);
  expect(next.useShell().kind).toBe('rail');
});

test('an unknown saved choice is left alone, and a choice made meanwhile wins', async () => {
  const odd = load(IPAD, undefined, 'floating');
  await odd.loadSidebar();
  expect(odd.useShell().kind).toBe('full');

  const quick = load(IPAD, undefined, 'hidden');
  const loading = quick.loadSidebar();
  quick.setSidebar('rail');
  await loading;
  expect(quick.useShell().kind).toBe('rail');
});
