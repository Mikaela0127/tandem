// From here on a chapter counts as read when choosing where to go on. Below 1, because
// a page rarely reports its very end.
export const READ_AT = 0.97;

// Where the reader goes on in a work: the first chapter not read yet, in reading order,
// or the last one when all are read. `progress`: chapter id -> 0..1. Null when there
// are no chapters.
export function nextUp(chapters, progress) {
  if (!chapters?.length) return null;
  const of = chapter => progress[chapter.id] ?? 0;
  const unread = chapters.findIndex(chapter => of(chapter) < READ_AT);
  const finished = unread < 0;
  const index = finished ? chapters.length - 1 : unread;
  return {
    index,
    chapter: chapters[index],
    progress: of(chapters[index]),
    started: chapters.some(chapter => of(chapter) > 0),
    finished,
  };
}
