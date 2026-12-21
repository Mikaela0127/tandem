import { estimatedWidth, fitsWithOriginal, numberedChapterTitle, splitChapterName } from '../../main/translation/chapterName';

test('the number stays out of what is translated', () => {
  expect(splitChapterName('12. The Long Way Home')).toEqual({ prefix: '12. ', title: 'The Long Way Home', numbered: null });
  expect(splitChapterName('The Long Way Home')).toEqual({ prefix: '', title: 'The Long Way Home', numbered: null });
  expect(splitChapterName('3. 2. Again')).toMatchObject({ prefix: '3. ', title: '2. Again' });
  expect(splitChapterName(null)).toEqual({ prefix: '', title: '', numbered: null });
});

test("AO3's own chapter names need no provider", () => {
  expect(splitChapterName('5. Chapter 5').numbered).toBe('5');
  expect(splitChapterName('5. Chapter 5: Home').numbered).toBeNull();
  expect(numberedChapterTitle('5')).toBe('第 5 章');
});

test('the original is shown only where both fit', () => {
  const opts = { width: 240, fontSize: 16, originalFontSize: 12 };
  expect(fitsWithOriginal('回家', 'Going Home', opts)).toBe(true);
  expect(fitsWithOriginal('漫长的回家之路', 'The Very Long and Winding Way Back Home', opts)).toBe(false);
  expect(estimatedWidth('家a', 10)).toBeCloseTo(16);
});
