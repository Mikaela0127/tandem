import { moreListWidth, withPage } from '../../main/utils/morePane';

describe('moreListWidth', () => {
  test('every iPad on its whole screen has room for both', () => {
    // mini upright beside the icons, 11" upright, 13" sideways beside the sidebar.
    [744 - 72, 834 - 72, 1376 - 260].forEach(width => {
      const list = moreListWidth(width);
      expect(list).toBeGreaterThanOrEqual(260);
      expect(width - list).toBeGreaterThanOrEqual(400);
    });
    expect(moreListWidth(1366)).toBe(320);
  });

  test('a small window, or one of large text, shows one at a time', () => {
    expect(moreListWidth(659)).toBe(0);
    expect(moreListWidth(660)).toBe(260);
    expect(moreListWidth(672, 1.5)).toBe(0);
  });
});

test('another page takes the place of all that are open, the list stays', () => {
  const state = { key: 'k', stale: false, index: 2, routes: [{ key: 'list' }, { key: 'a' }, { key: 'b' }] };
  expect(withPage(state, { name: 'Help' })).toEqual({ ...state, index: 1, routes: [{ key: 'list' }, { name: 'Help' }] });
  expect(state.routes).toHaveLength(3);
});
