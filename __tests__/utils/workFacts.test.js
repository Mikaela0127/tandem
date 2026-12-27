import { formatAO3Date } from '../../main/utils/dates';
import {
  bookmarksText,
  chaptersText,
  factLines,
  hitsText,
  kudosText,
  listedBook,
  readingOf,
  readingText,
  wordsText,
} from '../../main/utils/workFacts';

const t = (key, options = {}) => [key, ...Object.values(options)].join(' ');

test('a work of a list as its card takes it', () => {
  const same = {
    id: '7', title: 'Tea', author: 'harborbell', rating: 'Explicit', category: 'M/M', warningStatus: 'chooseNotToWarn',
    isCompleted: true, tags: ['Fluff'], warnings: ['Major Character Death'], description: 'Two cups.',
    descriptionHTML: '<p>Two cups.</p>', words: '48,210', language: 'English', currentChapter: 3, chapterCount: 7,
    bookmarks: 3,
  };
  // The day itself goes along: the card's menu saves the work from this.
  const updated = Date.UTC(2026, 10, 2);
  const work = { ...same, kudos: 0, hits: 95, updated };
  expect(listedBook(work, t)).toEqual({ ...same, likes: 0, views: 95, updated, lastUpdated: formatAO3Date(updated) });
  expect(listedBook({ ...work, updated: null }, t).lastUpdated).toBe('general_unknown');
  // Where a bookmark that is no work leads.
  const address = 'https://archiveofourown.org/series/12';
  expect(listedBook({ ...work, id: null, address }, t)).toMatchObject({ id: null, address });
});

test('numbers from the database and from a listing', () => {
  expect(wordsText({ words: 950 }, t)).toBe('screen_work_facts_words 950');
  expect(wordsText({ words: '48,210' }, t)).toBe('screen_work_facts_words 48,210');
  expect(wordsText({ words: 0 }, t)).toBe('screen_work_facts_words ?');
  expect(chaptersText({ currentChapter: 1, chapterCount: 1 }, t)).toBe('screen_work_facts_chapters 1 1 1');
  expect(chaptersText({ currentChapter: 7, chapterCount: '?' }, t)).toBe('screen_work_facts_chapters 7 ? 2');
  expect(kudosText(0, t)).toBe('component_card_kudos 0 0');
  expect(kudosText(1, t)).toBe('component_card_kudos 1 1');
  expect(kudosText('?', t)).toBe('component_card_kudos ? 2');
  expect(bookmarksText(744, t)).toBe('screen_work_facts_bookmarks 744 744');
  expect(hitsText(1, t)).toBe('screen_work_facts_hits 1 1');
});

describe('the facts of a work on its page', () => {
  const work = {
    words: 610692,
    currentChapter: 167,
    chapterCount: 167,
    language: '中文-普通话 國語',
    updated: Date.UTC(2026, 10, 2),
    kudos: 1968,
    bookmarks: 744,
    hits: 88140,
  };
  const say = {
    screen_work_facts_words: o => `${o.words} 字`,
    screen_work_facts_chapters: o => `${o.posted}/${o.total} 章`,
    screen_work_facts_updated: o => `更新 ${o.date}`,
    component_card_kudos: o => `${o.kudos} 赞`,
    screen_work_facts_bookmarks: o => `${o.bookmarks} 书签`,
    screen_work_facts_hits: o => `${o.hits} 点击`,
  };
  const zh = (key, options) => say[key]?.(options) ?? key;

  test('three lines, and no number apart from its unit', () => {
    expect(factLines(work, zh).split('\n')).toEqual([
      '610,692\u00a0字 · 167/167\u00a0章 · screen_work_complete',
      `中文-普通话 國語 · 更新 ${formatAO3Date(work.updated)}`,
      '1,968\u00a0赞 · 744\u00a0书签 · 88,140\u00a0点击',
    ]);
  });

  test('one saved long ago shows what it has', () => {
    const old = { ...work, words: null, language: null, updated: null, kudos: null, hits: 0, chapterCount: null };
    expect(factLines(old, zh).split('\n')).toEqual([
      '?\u00a0字 · 167/?\u00a0章 · screen_work_in_progress',
      '?\u00a0赞 · 744\u00a0书签 · 0\u00a0点击',
    ]);
    expect(factLines({ ...work, updated: null }, zh).split('\n')[1]).toBe('中文-普通话 國語');
  });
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
