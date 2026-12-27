// From here on a chapter counts as read when choosing where to go on. Below 1, because
// a page rarely reports its very end.
export const READ_AT = 0.97;

// Where the reader goes on in a work: the chapter read last or, when that was read to its
// end, the next one that was not; the last chapter when there is none. `progress`: chapter
// id -> 0..1. `read`: ids of chapters, the one read last first (ProgressDAO.getReadOrder);
// without any the search starts at the first chapter. Null when there are no chapters.
export function nextUp(chapters, progress, read = []) {
  if (!chapters?.length) return null;
  const of = chapter => progress[chapter.id] ?? 0;
  const places = new Map(chapters.map((chapter, index) => [String(chapter.id), index]));
  // The author may have taken a chapter away since.
  const last = places.get(String(read.find(id => places.has(String(id))))) ?? 0;
  const unread = chapters.findIndex((chapter, index) => index >= last && of(chapter) < READ_AT);
  const finished = unread < 0;
  const index = finished ? chapters.length - 1 : unread;
  return {
    index,
    chapter: chapters[index],
    progress: of(chapters[index]),
    started: index > 0 || chapters.some(chapter => of(chapter) > 0),
    finished,
  };
}
