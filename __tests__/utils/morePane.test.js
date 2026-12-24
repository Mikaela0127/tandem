import { moreListWidth, titleShift, withPage } from '../../main/utils/morePane';

jest.mock('react-native', () => ({ Platform: { OS: 'ios', isPad: true } }));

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

describe('titleShift', () => {
  // Where the title starts: the padding of the header, the shift, and its gap.
  const titleAt = (width, page) => page.header + titleShift(width, page) + page.gap;

  test('the title stands over the content, however wide the page is', () => {
    [400, 760, 818, 1056].forEach(width => {
      const inside = { header: 20, gap: 16, content: 16 };
      expect(titleAt(width, inside)).toBe(Math.max(0, (width - 760) / 2) + 16);
      const outside = { header: 20, gap: 16, content: 0, outside: 20 };
      expect(titleAt(width, outside)).toBe(20 + Math.max(0, (width - 40 - 760) / 2));
    });
  });

  test('and at the edge where the page has several columns', () => {
    expect(titleAt(1056, { header: 20, gap: 16, content: 24, wide: true })).toBe(24);
  });
});
