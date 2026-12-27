/**
 * The chapter of a work that has only one: AO3 names no id for it, so it has the negated one of the
 * work. With the second chapter it gets an id of its own.
 */
export const onlyChapterId = workId => -parseInt(workId, 10);

/** The first chapter, if this list is not that of a work of one chapter. */
export const firstOfSeveral = (workId, chapters) =>
  chapters.some(({ id }) => id === onlyChapterId(workId)) ? undefined : chapters.find(({ number }) => number === 1);
