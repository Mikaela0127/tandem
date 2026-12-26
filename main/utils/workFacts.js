import { formatAO3Date } from './dates';

/** A work of one of AO3's lists as its card takes it (BookCard). */
export const listedBook = (work, t) => ({
  id: work.id,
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
  lastUpdated: work.updated ? formatAO3Date(work.updated) : t('general_unknown'),
  likes: work.kudos,
  bookmarks: work.bookmarks,
  words: work.words,
  views: work.hits,
  language: work.language,
  currentChapter: work.currentChapter,
  chapterCount: work.chapterCount,
});

// The numbers of a work as texts to show. AO3 leaves some of them open, and its
// listings give the words already written out ("48,210").
const amount = n => (typeof n === 'number' ? n.toLocaleString() : n || '?');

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
  return t('component_card_kudos', { kudos: amount(kudos), count: typeof kudos === 'number' ? kudos : 2 });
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
