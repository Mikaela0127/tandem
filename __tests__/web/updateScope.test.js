// Library updates check only works in the library that may have new chapters.
import {
  FILL_TRIES_LAST,
  failureKind,
  isAboutWork,
  MAX_FILL_TRIES,
  MAX_FILLS_PER_RUN,
  newChapters,
  noteFillTry,
  postedBefore,
  worksToCheck,
  worksToFill,
} from '../../main/web/updateScope';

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

test.each([
  ['a few new ones', 3, 5, 3],
  ['a great many new ones', 5, 900, 5],
  ['one that has passed a thousand since', 990, 1005, 990],
  ['one that was read without its thousands', 234, 1236, 1234],
  ['one with several thousands', 234, 2236, 2234],
  ['such a one that has lost a chapter since', 234, 1233, 1234],
  ['one that is read as it is', 1234, 1236, 1234],
  ['one of which nothing is known', 0, 1236, Infinity],
])('how many chapters a work had when it was saved: %s', (_, saved, posted, before) => {
  expect(postedBefore(saved, posted)).toBe(before);
});

// The ids of the stored chapters and of those that AO3 lists now, each in their order.
test.each([
  ['at the end', [71, 72], 2, [71, 72, 73, 74], ['3: 73', '4: 74']],
  ['before others', [71, 72, 73], 3, [71, 74, 72, 73], ['2: 74']],
  ['before others and at the end', [71, 72], 2, [73, 71, 72, 74], ['1: 73', '4: 74']],
  ['while another one was taken away', [71, 72, 73], 3, [71, 73, 74, 75], ['4: 75']],
  // The first one gets an id with it.
  ['as the second one', [-7], 1, [71, 72], ['2: 72']],
  ['as the second one, before the first', [-7], 1, [72, 71], ['1: 72']],
  ['since a list counted them', [], 2, [71, 72, 73], ['3: 73']],
  ['and stored by now without having been counted', [71, 72, 73], 2, [71, 72, 73], ['3: 73']],
  ['which the list lacks', [71, 72], 2, [71, 72], ['3: undefined'], 3],
  ['of which the page counts only the first', [71, 72], 2, [71, 72, 73, 74], ['3: 73'], 3],
])('the new chapters of a work, posted %s', (_, stored, saved, now, found, posted = now.length) => {
  const chapters = now.map((id, i) => ({ id, number: i + 1 }));
  const numbers = new Map(stored.map((id, i) => [id, i + 1]));
  const news = newChapters({ id: '7', currentChapter: posted, chapters }, saved, numbers);
  expect(news.map(({ number, id }) => `${number}: ${id}`)).toEqual(found);
});

describe('complete works with chapters missing', () => {
  const complete = (id, posted) => ({ id, chapterCount: posted, currentChapter: posted });
  const ids = (...args) => worksToFill(...args).map(w => w.id);

  test('only complete library works with fewer chapters stored than posted', () => {
    const works = [
      complete('1', 5), // none stored
      complete('2', 5), // some stored
      complete('3', 5), // all stored
      complete('4', 5), // history only
      { id: '5', chapterCount: '?', currentChapter: 5 }, // checked anyway
      complete('6', null), // nothing known
    ];
    const stored = new Map([['2', 3], ['3', 5]]);
    expect(ids(works, ['1', '2', '3', '5', '6'], stored, {})).toEqual(['1', '2']);
  });

  test('a work AO3 keeps answering the same way for is left alone, until its numbers change', () => {
    let tries = {};
    for (let i = 0; i < MAX_FILL_TRIES; i++) {
      expect(ids([complete('1', 5)], ['1'], new Map([['1', 4]]), tries)).toEqual(['1']);
      tries = noteFillTry(tries, '1', 5, 4);
    }
    expect(ids([complete('1', 5)], ['1'], new Map([['1', 4]]), tries)).toEqual([]);
    expect(ids([complete('1', 6)], ['1'], new Map([['1', 4]]), tries)).toEqual(['1']);
    expect(noteFillTry(tries, '1', 5, 5)).toEqual({});
    // Asked again after a month, three times more.
    const later = Date.now() + FILL_TRIES_LAST + 1000;
    expect(worksToFill([complete('1', 5)], ['1'], new Map([['1', 4]]), tries, later)).toHaveLength(1);
    expect(noteFillTry(tries, '1', 5, 4, later)['1'].count).toBe(1);
  });

  test('one run checks a limited number of them', () => {
    const works = Array.from({ length: MAX_FILLS_PER_RUN + 5 }, (_, i) => complete(String(i), 1));
    expect(worksToFill(works, works.map(w => w.id), new Map(), {})).toHaveLength(MAX_FILLS_PER_RUN);
  });

  test('a failure that says nothing about the work is no try', () => {
    expect(isAboutWork({ status: 404 }, 'work')).toBe(true);
    expect(isAboutWork(new Error('UNIQUE constraint failed'), 'ao3')).toBe(true);
    expect(isAboutWork(new Error('No chapter index on the page'), 'ao3')).toBe(true);
    expect(isAboutWork(new TypeError("Cannot read property 'x' of undefined"), 'ao3')).toBe(true);
    expect(isAboutWork({}, 'pause')).toBe(false);
    expect(isAboutWork(new TypeError('Network request failed'), 'ao3')).toBe(false);
    expect(isAboutWork(new TypeError('Network request timed out'), 'ao3')).toBe(false);
    expect(isAboutWork(Object.assign(new Error('AO3 did not answer in time'), { name: 'RequestTimeoutError' }), 'ao3')).toBe(false);
    expect(isAboutWork({ name: 'CloudflareBlockedError' }, 'ao3')).toBe(false);
    expect(isAboutWork({ response: { status: 500 }, message: 'x' }, 'ao3')).toBe(false);
    expect(isAboutWork({ response: { status: 403 }, message: 'x' }, 'ao3')).toBe(false);
    expect(isAboutWork({ status: 418 }, 'ao3')).toBe(false);
  });
});
