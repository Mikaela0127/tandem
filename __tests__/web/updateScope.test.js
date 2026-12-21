// Library updates check only works in the library that may have new chapters.
import { failureKind, worksToCheck } from '../../main/web/updateScope';

test('only library works with chapters left to see are checked', () => {
  const works = [
    { id: 1, chapterCount: 5, currentChapter: 3 }, // in library, in progress
    { id: 2, chapterCount: 4, currentChapter: 4 }, // in library, all seen
    { id: 3, chapterCount: null, currentChapter: 7 }, // in library, open-ended
    { id: 4, chapterCount: 9, currentChapter: 2 }, // history only
  ];
  expect(worksToCheck(works, ['1', 2, '3']).map(w => w.id)).toEqual([1, 3]);
  expect(worksToCheck(works, [])).toEqual([]);
});

test('a pause ends the run, a gone work is skipped, anything else counts as AO3 failing', () => {
  const isPause = e => e?.pause === true;
  expect(failureKind({ pause: true }, isPause)).toBe('pause');
  expect(failureKind({ response: { status: 404 } }, isPause)).toBe('work');
  expect(failureKind({ status: 410 }, isPause)).toBe('work');
  expect(failureKind({ response: { status: 503 } }, isPause)).toBe('ao3');
  expect(failureKind(new Error('Network request failed'), isPause)).toBe('ao3');
});
