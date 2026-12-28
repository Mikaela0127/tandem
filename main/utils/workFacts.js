import { formatAO3Date } from './dates';
import { isWorkComplete } from './workStatus';

/** A work of one of AO3's lists as its card takes it (BookCard). */
export const listedBook = (work, t) => ({
  id: work.id,
  address: work.address,
  title: work.title,
  author: work.author,
  rating: work.rating,
  category: work.category,
  warningStatus: work.warningStatus,
  isCompleted: work.isCompleted,
  tags: work.tags,
  warnings: work.warnings,
  description: work.description,
  descriptionHTML: work.descriptionHTML,
  updated: work.updated,
  lastUpdated: work.updated ? formatAO3Date(work.updated) : t('general_unknown'),
  likes: work.kudos,
  bookmarks: work.bookmarks,
  words: work.words,
  views: work.hits,
  language: work.language,
  currentChapter: work.currentChapter,
  chapterCount: work.chapterCount,
});

// What a work has for its author where AO3 links none (fetchWorks.js, fetchWork.js).
const NO_PROFILE = ['Anonymous', 'Unknown author'];
export const hasProfile = author => !NO_PROFILE.includes(author);

// The numbers of a work as texts to show. AO3 leaves some of them open, and its
// listings give the words already written out ("48,210").
const amount = n => (typeof n === 'number' ? n.toLocaleString() : n || '?');
// For the plural forms: several, where the number is open.
const several = n => (typeof n === 'number' ? n : 2);

export function wordsText(work, t) {
  return t('screen_work_facts_words', { words: amount(work?.words || '?') });
}

export function chaptersText(work, t) {
  const total = Number(work?.chapterCount) || '?';
  return t('screen_work_facts_chapters', {
    posted: work?.currentChapter ?? '?',
    total,
    count: total === 1 ? 1 : 2,
  });
}

export function kudosText(kudos, t) {
  return t('component_card_kudos', { kudos: amount(kudos), count: several(kudos) });
}

export function bookmarksText(bookmarks, t) {
  return t('screen_work_facts_bookmarks', { bookmarks: amount(bookmarks), count: several(bookmarks) });
}

export function hitsText(hits, t) {
  return t('screen_work_facts_hits', { hits: amount(hits), count: several(hits) });
}

/** The facts of a work in three short lines, for its page. One saved long ago lacks some of them. */
export function factLines(work, t) {
  // With large text a line breaks between two numbers, not between a number and its unit.
  const numbers = (...texts) => texts.map(text => text.replace(/ /g, '\u00a0'));
  return [
    [
      ...numbers(wordsText(work, t), chaptersText(work, t)),
      t(isWorkComplete(work) ? 'screen_work_complete' : 'screen_work_in_progress'),
    ],
    [work?.language, work?.updated && t('screen_work_facts_updated', { date: formatAO3Date(work.updated) })],
    numbers(kudosText(work?.kudos, t), bookmarksText(work?.bookmarks, t), hitsText(work?.hits, t)),
  ]
    .map(facts => facts.filter(Boolean).join(' · '))
    .filter(Boolean)
    .join('\n');
}

// The reader's place (ProgressDAO.readingIn, which knows only the stored chapters) in a
// work as AO3 lists it now: chapters posted since are still to be read.
export function readingOf(reading, work) {
  const posted = Number(work?.currentChapter) || 0;
  if (!reading || posted <= reading.total) return reading;
  const place = reading.finished ? { index: reading.total, progress: 0, finished: false } : {};
  return { ...reading, ...place, total: posted };
}

// Where the reader is in a work, for its card.
export function readingText(reading, complete, t) {
  if (reading.finished) return t(complete ? 'component_card_finished' : 'component_card_up_to_date');
  const number = reading.index + 1;
  const percent = Math.round(reading.progress * 100);
  if (reading.total === 1) return t('component_card_reading_only_chapter', { percent });
  return percent > 0
    ? t('component_card_reading', { number, percent })
    : t('component_card_next_chapter', { number });
}
