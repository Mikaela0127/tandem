// Whether a work is finished. Up to 0.1.8 a work read from its own page was stored without
// the flag, so all its planned chapters being posted counts too. AO3 writes an open total as "?".
export function isWorkComplete(work) {
  if (work?.isCompleted) return true;
  const total = Number(work?.chapterCount);
  return total > 0 && total === Number(work?.currentChapter);
}
