// Posted and planned chapters as AO3 shows them: "3/10", "12/?".
const POSTED = /(\d+)\s*\/\s*(\d+|\?)/;

// Why a parsed work page must not be saved, or null when it may be.
//
// An error page, a login page or a Cloudflare page can arrive as a normal reply
// (WebviewFetcher passes 403 and 503 pages on). Parsed as a work it has no title
// and no chapters; saving it would rename the work and delete its stored chapters.
//
// `chaptersFound`: how many chapters the chapter list gave; leave it out before
// the list has been fetched.
export function workPageProblem({ title, chapterStat, chaptersFound }) {
  const match = POSTED.exec(chapterStat || '');
  if (!title && !match) return 'not a work page';
  const posted = match ? parseInt(match[1], 10) : 1;
  if (chaptersFound === 0 && posted > 1) return 'chapter list missing';
  return null;
}
