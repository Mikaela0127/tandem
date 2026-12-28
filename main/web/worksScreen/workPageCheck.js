// Posted and planned chapters as AO3 shows them: "3/10", "12/?", "1,234/1,234".
const CHAPTERS = /(\d[\d,]*)\s*\/\s*(\d[\d,]*|\?)/;
const numberOf = text => parseInt(text.replace(/,/g, ''), 10);

/** The two numbers, { current, total }, `total` being null where AO3 has "?"; null for a text without them. */
export function chaptersIn(text) {
  const match = CHAPTERS.exec(text || '');
  return match && { current: numberOf(match[1]), total: match[2] === '?' ? null : numberOf(match[2]) };
}

// Why a parsed work page must not be saved, or null when it may be.
//
// An error page or a login page can arrive as a normal reply. Parsed as a work it
// has no title and no chapters; saving it would rename the work and delete its stored chapters.
//
// `chaptersFound`: how many chapters the chapter list gave; leave it out before
// the list has been fetched.
export function workPageProblem({ title, chapterStat, chaptersFound }) {
  const chapters = chaptersIn(chapterStat);
  if (!title && !chapters) return 'not a work page';
  const posted = chapters?.current ?? 1;
  if (chaptersFound === 0 && posted > 1) return 'chapter list missing';
  return null;
}
