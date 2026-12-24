import { cardAt, offsetOf } from '../../main/utils/keptPlace';

jest.mock('react-native', () => ({ Platform: { OS: 'ios', isPad: true } }));

// Twelve cards of 200 in rows of `columns`, under a header of 100.
const cards = columns =>
  Array.from({ length: 12 }, (_, i) => {
    const top = 100 + Math.floor(i / columns) * 200;
    return { id: i, top, bottom: top + 200 };
  });
const move = (from, to, y) => {
  const held = cardAt(cards(from), y);
  return offsetOf(held, cards(to).find(({ id }) => id === held.id));
};

test('the card at the top stays there in another number of columns', () => {
  // Card 6 with 50 of it above the edge.
  expect(move(1, 1, 100 + 6 * 200 + 50)).toBe(1350);
  expect(move(1, 3, 100 + 6 * 200 + 50)).toBe(100 + 2 * 200 + 50);
  expect(move(3, 1, 100 + 2 * 200 + 50)).toBe(1350);
});

test('the top of the page stays the top, and a part of the header above a card the same part', () => {
  expect(cardAt(cards(2), 0)).toBeNull();
  expect(cardAt(cards(2), -30)).toBeNull();
  expect(move(1, 2, 60)).toBe(60);
});

test('a card that became lower is left at the same part of it', () => {
  const held = cardAt([{ id: 'a', top: 0, bottom: 400 }], 200);
  expect(offsetOf(held, { top: 1000, bottom: 1100 })).toBe(1050);
});

test('under the last card there is nothing to hold on to', () => {
  expect(cardAt(cards(1), 5000)).toBeNull();
});
