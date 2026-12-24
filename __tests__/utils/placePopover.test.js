import { placePopover } from '../../main/utils/placePopover';

const window = { width: 1000, height: 800 };
const size = { width: 320, height: 300 };

test('hangs under its button, right edges in line', () => {
  const place = placePopover({ anchor: { x: 700, y: 100, width: 80, height: 40 }, size, window });
  expect(place).toMatchObject({ left: 460, top: 148, width: 320 });
});

test('a menu starts at the touched point, and stays inside at the right edge', () => {
  const at = x => placePopover({ anchor: { x, y: 100, width: 1, height: 1 }, size, window, side: 'start' }).left;
  expect(at(300)).toBe(300);
  expect(at(900)).toBe(668);
});

test('stands above a button near the bottom', () => {
  const place = placePopover({ anchor: { x: 700, y: 700, width: 80, height: 40 }, size, window });
  expect(place.top + size.height).toBeLessThanOrEqual(700);
});

test('stands beside an icon of the sidebar, drawn up from the bottom edge', () => {
  const place = placePopover({ anchor: { x: 12, y: 740, width: 48, height: 48 }, size, window, side: 'right' });
  expect(place.left).toBe(68);
  expect(place.top + size.height).toBe(788);
});

test('stays inside every window, scrolling where it is too tall', () => {
  for (let width = 320; width <= 1400; width += 60) {
    for (let height = 320; height <= 1400; height += 90) {
      for (const side of ['below', 'start', 'right']) {
        const anchor = { x: width - 60, y: height / 2, width: 44, height: 44 };
        const insets = { top: 24, bottom: 20 };
        const place = placePopover({ anchor, size: { width: 320, height: 900 }, window: { width, height }, insets, side });
        expect(place.left).toBeGreaterThanOrEqual(12);
        expect(place.left + place.width).toBeLessThanOrEqual(width - 12);
        expect(place.top).toBeGreaterThanOrEqual(36);
        expect(place.top + Math.min(900, place.maxHeight)).toBeLessThanOrEqual(height - 32);
        expect(place.maxHeight).toBeGreaterThan(80);
      }
    }
  }
});

test('stays in sight when its anchor has left the window', () => {
  for (const side of ['below', 'start']) {
    for (const y of [-400, -20, 820, 1500]) {
      const place = placePopover({ anchor: { x: 300, y, width: 1, height: 1 }, size, window, side });
      expect(place.top).toBeGreaterThanOrEqual(12);
      expect(place.top + Math.min(size.height, place.maxHeight)).toBeLessThanOrEqual(788);
      expect(place.maxHeight).toBeGreaterThan(300);
    }
  }
});
