import { isWorkComplete } from '../../main/utils/workStatus';

test('the flag, or every planned chapter posted', () => {
  expect(isWorkComplete({ isCompleted: true })).toBe(true);
  expect(isWorkComplete({ isCompleted: null, currentChapter: 12, chapterCount: 12 })).toBe(true);
  expect(isWorkComplete({ isCompleted: 0, currentChapter: '1', chapterCount: '1' })).toBe(true);
});

test('chapters still to come, or an open total', () => {
  expect(isWorkComplete({ currentChapter: 7, chapterCount: 12 })).toBe(false);
  expect(isWorkComplete({ currentChapter: 7, chapterCount: '?' })).toBe(false);
  expect(isWorkComplete({ currentChapter: 0, chapterCount: 0 })).toBe(false);
  expect(isWorkComplete({})).toBe(false);
  expect(isWorkComplete(null)).toBe(false);
});
