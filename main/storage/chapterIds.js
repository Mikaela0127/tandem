/**
 * The chapter of a work that has only one: AO3 names no id for it, so it has the negated one of the
 * work. With the second chapter it gets an id of its own.
 */
export const onlyChapterId = workId => -parseInt(workId, 10);

/**
 * The chapter that once was the only one, if this list is not that of a work of one chapter. It is the
 * oldest: AO3 counts its ids up, and an author can put a new chapter before it.
 */
export const onceOnly = (workId, chapters) =>
  chapters.some(({ id }) => id === onlyChapterId(workId))
    ? undefined
    : chapters.reduce((oldest, chapter) => (oldest?.id < chapter.id ? oldest : chapter), undefined);
