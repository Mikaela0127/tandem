/**
 * What the page of a work is opened with to go on to a new chapter: by its id, as a link does, since the author can have
 * moved chapters and AO3's numbers count drafts as well. Only one that AO3's index did not have yet is without
 * (updater.js), and so is a notification from an earlier version. A link to the first chapter means the work, but a new
 * one can be the first.
 */
export const newChapterPlace = ({ workId, chapterID, chapterNumber }) =>
  chapterID > 0
    ? { url: `https://archiveofourown.org/works/${workId}/chapters/${chapterID}`, opensFirst: true }
    : { loadChapter: chapterNumber - 1 };
