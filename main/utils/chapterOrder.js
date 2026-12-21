// The work screen's chapter list in the order the reader chose. Each row keeps its
// position in the work (originalIndex), which reading and navigation use.
export function normalizeChapterOrder(order) {
  return order === 'oldest' ? 'oldest' : 'newest';
}

export function orderChapters(chapters, order) {
  const rows = (chapters || []).map((chapter, originalIndex) => ({ ...chapter, originalIndex }));
  return normalizeChapterOrder(order) === 'newest' ? rows.reverse() : rows;
}
