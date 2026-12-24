import fs from 'fs';
import path from 'path';

// `inset`: what the sidebar takes from the page.
const load = (platform, window = { width: 1376, height: 1032 }, fontScale = 1, inset = 0, screen = window) => {
  let layout;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Platform: platform,
      Dimensions: { get: which => (which === 'screen' ? screen : window), addEventListener: () => ({ remove: () => {} }) },
      PixelRatio: { getFontScale: () => fontScale },
    }));
    jest.doMock('react', () => ({
      ...jest.requireActual('react'),
      useSyncExternalStore: (_subscribe, read) => read(),
      useContext: () => inset,
    }));
    layout = require('../../main/utils/wideLayout');
  });
  return layout;
};
afterEach(() => {
  jest.dontMock('react-native');
  jest.dontMock('react');
});
const IPAD = { OS: 'ios', isPad: true };

test.each([
  ['mini, upright', 744, 2, false],
  ['mini, sideways', 1133, 3, true],
  ['11 inch, upright', 834, 2, false],
  ['11 inch, sideways', 1210, 3, true],
  ['13 inch, upright', 1032, 2, true],
  ['13 inch, sideways', 1376, 3, true],
  ['half of a 13 inch', 682, 2, false],
  ['a third of a 13 inch', 460, 1, false],
  ['the smallest window', 375, 1, false],
])('an iPad window: %s', (_name, width, columns, twoParts) => {
  const layout = load(IPAD, { width, height: 1000 }).useWideLayout();
  expect(layout.columns).toBe(columns);
  expect(layout.workDetails > 0).toBe(twoParts);
  expect(layout.filterPanel > 0).toBe(twoParts);
});

test.each([
  ['13 inch, sideways, beside the sidebar', 1376, 260, 3, true],
  ['13 inch, upright, beside the sidebar', 1032, 260, 2, false],
  ['13 inch, upright, beside the icons', 1032, 72, 2, true],
  ['11 inch, sideways, beside the sidebar', 1210, 260, 2, true],
  ['11 inch, upright, beside the icons', 834, 72, 2, false],
  ['mini, upright, beside the icons', 744, 72, 2, false],
  ['13 inch, sideways, beside the icons', 1376, 72, 3, true],
])('a page beside the sidebar: %s', (_name, width, inset, columns, twoParts) => {
  const layout = load(IPAD, { width, height: 1000 }, 1, inset).useWideLayout();
  expect(layout.columns).toBe(columns);
  expect(layout.filterPanel > 0).toBe(twoParts);
  expect(layout.workDetails > 0).toBe(twoParts);
  // Results and chapters keep the width of a card.
  if (twoParts) expect(width - inset - layout.filterPanel).toBeGreaterThan(500);
  if (twoParts) expect(width - inset - layout.workDetails).toBeGreaterThan(450);
});

test.each([
  ['an iPhone', { OS: 'ios', isPad: false }],
  ['an Android phone', { OS: 'android' }],
])('%s keeps one column, however wide', (_name, platform) => {
  expect(load(platform, undefined, 1, 0, { width: 914, height: 411 }).useWideLayout()).toMatchObject({ columns: 1, cardWidth: undefined, filterPanel: 0, workDetails: 0 });
});

// 1280 x 800 and 960 x 600 dp, as their windows are beside the sidebar.
test.each([
  ['11 inch, sideways, beside the sidebar', 1280, 260, 2, true, true],
  ['11 inch, sideways, beside the icons', 1280, 72, 3, true, true],
  ['11 inch, upright, beside the icons', 800, 72, 2, false, false],
  ['8 inch, sideways, beside the icons', 960, 72, 2, false, true],
  ['8 inch, upright', 600, 0, 1, false, false],
  ['half of an 11 inch', 632, 0, 1, false, false],
])('a page on an Android tablet: %s', (_name, width, inset, columns, filters, details) => {
  const layout = load({ OS: 'android' }, { width, height: 800 }, 1, inset, { width: 1280, height: 800 }).useWideLayout();
  expect(layout.columns).toBe(columns);
  expect(layout.filterPanel > 0).toBe(filters);
  expect(layout.workDetails > 0).toBe(details);
});

test('cards by day fit their row also where a window is not a whole number wide', () => {
  const { dayColumns, CARD_GAP, PAGE_PADDING } = load({ OS: 'android' }, undefined, 1, 0, { width: 1204.7, height: 753 });
  // 2560 pixels at 340 dpi, and half of them.
  for (const width of [1204.7059, 944.7059, 684.2353]) {
    const { rail, cardWidth } = dayColumns(width);
    const row = Math.fround(Math.fround(width) - 2 * PAGE_PADDING - rail);
    expect(2 * cardWidth + CARD_GAP).toBeLessThan(row);
    expect(2 * cardWidth + CARD_GAP).toBeGreaterThan(row - 1);
  }
});

test('cards, gaps and margins fill the width', () => {
  const { cardColumns, CARD_GAP, PAGE_PADDING } = load(IPAD);
  for (let width = 700; width < 2000; width += 13) {
    const { columns, cardWidth } = cardColumns(width);
    if (columns === 1) continue;
    expect(columns * cardWidth + (columns - 1) * CARD_GAP + 2 * PAGE_PADDING).toBeCloseTo(width);
    expect(cardWidth).toBeGreaterThanOrEqual(columns > 2 ? 340 : 300);
  }
});

test('larger text gets fewer, wider cards, and one part instead of two', () => {
  const { cardColumns, sideParts } = load(IPAD);
  expect(cardColumns(1376, 1.6).columns).toBe(2);
  expect(cardColumns(1376, 3).columns).toBe(1);
  expect(sideParts(1376, 1.3).filterPanel).toBeGreaterThan(360);
  expect(sideParts(1376, 1.6)).toEqual({ filterPanel: 0, workDetails: 0 });
  // Smaller text leaves the cards as they are.
  expect(cardColumns(1376, 0.8)).toEqual(cardColumns(1376, 1));
});

test('there is room for a card beside the filters', () => {
  const { cardColumns, sideParts } = load(IPAD);
  const results = 900 - sideParts(900).filterPanel;
  expect(results).toBeGreaterThan(375);
  expect(cardColumns(1376 - sideParts(1376).filterPanel).columns).toBe(2);
});

test('every list of work cards uses the same list', () => {
  const screens = path.join(__dirname, '../../main/screens');
  for (const file of ['Library', 'Browse', 'more/BookmarksScreen', 'more/ReadLaterScreen', 'more/UserWorkScreen']) {
    const source = fs.readFileSync(path.join(screens, `${file}.jsx`), 'utf8');
    expect(source).toContain('<WorkList');
    expect(source).toContain('cardWidth={cardWidth}');
    expect(source).not.toContain('<FlatList');
  }
});

test('days stand beside their cards only where two cards still fit there', () => {
  const { dayColumns, CARD_GAP, PAGE_PADDING } = load(IPAD);
  // The mini held upright beside the icons, the 13-inch one held sideways beside the sidebar.
  expect(dayColumns(400)).toEqual({ rail: 0, cardWidth: undefined });
  expect(dayColumns(684)).toEqual({ rail: 0, cardWidth: 310 });
  expect(dayColumns(1116)).toEqual({ rail: 204, cardWidth: 424 });
  for (let width = 300; width <= 1500; width += 1) {
    const { rail, cardWidth } = dayColumns(width);
    if (cardWidth) expect(rail + 2 * cardWidth + CARD_GAP + 2 * PAGE_PADDING).toBeLessThanOrEqual(width);
    else expect(rail).toBe(0);
  }
});

test('a mini held sideways has the details of a work beside its chapters, also beside the sidebar', () => {
  const { sideParts } = load(IPAD);
  expect(sideParts(879)).toEqual({ filterPanel: 0, workDetails: 404 });
  expect(sideParts(869).workDetails).toBe(0);
});
