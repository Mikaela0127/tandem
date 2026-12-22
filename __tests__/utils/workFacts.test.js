import { chaptersText, kudosText, readingOf, readingText, wordsText } from '../../main/utils/workFacts';

const t = (key, options = {}) => [key, ...Object.values(options)].join(' ');

test('numbers from the database and from a listing', () => {
  expect(wordsText({ words: 950 }, t)).toBe('screen_work_facts_words 950');
  expect(wordsText({ words: '48,210' }, t)).toBe('screen_work_facts_words 48,210');
  expect(wordsText({ words: 0 }, t)).toBe('screen_work_facts_words ?');
  expect(chaptersText({ currentChapter: 1, chapterCount: 1 }, t)).toBe('screen_work_facts_chapters 1 1 1');
  expect(chaptersText({ currentChapter: 7, chapterCount: '?' }, t)).toBe('screen_work_facts_chapters 7 ? 2');
  expect(kudosText(0, t)).toBe('component_card_kudos 0 2');
  expect(kudosText(1, t)).toBe('component_card_kudos 1 1');
  expect(kudosText('?', t)).toBe('component_card_kudos ? 2');
});

test('where the reader is', () => {
  const at = { index: 2, progress: 0.42, total: 7, finished: false };
  expect(readingText(at, false, t)).toBe('component_card_reading 3 42');
  expect(readingText({ ...at, progress: 0 }, false, t)).toBe('component_card_next_chapter 3');
  expect(readingText({ ...at, index: 0, total: 1 }, true, t)).toBe('component_card_reading_only_chapter 42');
  expect(readingText({ ...at, finished: true }, true, t)).toBe('component_card_finished');
  expect(readingText({ ...at, finished: true }, false, t)).toBe('component_card_up_to_date');
});

test('chapters posted since the last one read are still to be read', () => {
  const read = { index: 6, progress: 1, total: 7, finished: true };
  expect(readingOf(read, { currentChapter: 7 })).toBe(read);
  expect(readingOf(read, { currentChapter: '?' })).toBe(read);
  expect(readingOf(read, { currentChapter: 8 })).toEqual({ index: 7, progress: 0, total: 8, finished: false });
  const partly = { index: 2, progress: 0.4, total: 7, finished: false };
  expect(readingOf(partly, { currentChapter: 8 })).toEqual({ ...partly, total: 8 });
  expect(readingOf(null, { currentChapter: 8 })).toBeNull();
});
