jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 1376 }), addEventListener: () => ({ remove: () => {} }) },
  PixelRatio: { getFontScale: () => 1 },
  Platform: { OS: 'ios', isPad: true },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ left: 0, right: 0 }) }));
const { CLOSED, closePanel, placePanels, togglePanel } = require('../../main/utils/readerPanels');

const where = (width, state, scale = 1) => {
  const { left, right } = placePanels(width, scale, state);
  return [left.where, right.where];
};
const press = (width, ...buttons) =>
  buttons.reduce((state, [side, what]) => togglePanel(width, 1, state, side, what), CLOSED);
const CHAPTERS = ['left', 'chapters'];
const COMMENTS = ['right', 'comments'];
const TRANSLATION = ['right', 'translation'];

test('nothing is open until the reader asks', () => {
  expect(where(1376, CLOSED)).toEqual(['closed', 'closed']);
});

test.each([
  ['13 inch, sideways', 1376, ['beside', 'beside']],
  ['11 inch, sideways', 1210, ['beside', 'beside']],
  ['mini, sideways', 1133, ['away', 'beside']],
  ['13 inch, upright', 1032, ['away', 'beside']],
  ['11 inch, upright', 834, ['away', 'over']],
  ['mini, upright', 744, ['away', 'over']],
])('chapters and then comments: %s', (_name, width, expected) => {
  expect(where(width, press(width, CHAPTERS, COMMENTS))).toEqual(expected);
});

test('its button closes a panel, and changes what stands at a side', () => {
  expect(press(1376, COMMENTS, COMMENTS)).toEqual(CLOSED);
  expect(press(834, COMMENTS, COMMENTS)).toEqual(CLOSED);
  expect(placePanels(1376, 1, press(1376, COMMENTS, TRANSLATION)).right).toMatchObject({ what: 'translation', where: 'beside' });
});

test('a smaller window puts a panel away instead of over the text, and brings it back', () => {
  const state = press(1376, CHAPTERS);
  expect(where(700, state)).toEqual(['away', 'closed']);
  expect(where(1376, state)).toEqual(['beside', 'closed']);
  // Its button then opens it over the text.
  expect(where(700, togglePanel(700, 1, state, ...CHAPTERS))).toEqual(['over', 'closed']);
});

test('a panel that can only lie over the text does not put the other away', () => {
  // Room for the chapters beside the text, not for the wider comments.
  const width = [...Array(400).keys()].map(i => 700 + i).find(w => {
    const both = placePanels(w, 1, press(1376, CHAPTERS, COMMENTS));
    return w - both.left.width >= 560 && w - both.right.width < 560;
  });
  expect(width).toBeDefined();
  expect(where(width, press(1376, CHAPTERS, COMMENTS))).toEqual(['beside', 'away']);
});

test('closing one leaves the room to the other', () => {
  const state = press(1032, CHAPTERS, COMMENTS);
  expect(where(1032, closePanel(state, 'right'))).toEqual(['beside', 'closed']);
});

test('at any width and text size the text keeps its room, and a panel stays in the window', () => {
  const states = [press(1376, CHAPTERS), press(1376, COMMENTS), press(1376, CHAPTERS, COMMENTS), press(500, CHAPTERS), press(500, COMMENTS)];
  for (const scale of [0.8, 1, 1.3, 2, 3]) {
    for (let width = 320; width <= 1600; width += 7) {
      for (const state of states) {
        const { left, right } = placePanels(width, scale, state);
        const beside = [left, right].filter(panel => panel.where === 'beside');
        if (beside.length) expect(width - beside.reduce((sum, panel) => sum + panel.width, 0)).toBeGreaterThanOrEqual(560);
        for (const panel of [left, right]) if (panel.where === 'over') expect(panel.width).toBeLessThanOrEqual(width);
      }
    }
  }
});
