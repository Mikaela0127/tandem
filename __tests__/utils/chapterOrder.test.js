import { normalizeChapterOrder, orderChapters } from '../../main/utils/chapterOrder';

const chapters = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('newest first is the default and keeps each chapter’s place in the work', () => {
  expect(orderChapters(chapters).map(c => [c.id, c.originalIndex])).toEqual([['c', 2], ['b', 1], ['a', 0]]);
  expect(orderChapters(chapters, 'newest')).toEqual(orderChapters(chapters));
});

test('first chapter first lists the work in order', () => {
  expect(orderChapters(chapters, 'oldest').map(c => [c.id, c.originalIndex])).toEqual([['a', 0], ['b', 1], ['c', 2]]);
});

test('an unknown stored value falls back to newest first; the input is not changed', () => {
  expect(normalizeChapterOrder('sideways')).toBe('newest');
  expect(normalizeChapterOrder(undefined)).toBe('newest');
  orderChapters(chapters, 'newest');
  expect(chapters.map(c => c.id)).toEqual(['a', 'b', 'c']);
  expect(orderChapters(null, 'oldest')).toEqual([]);
});
