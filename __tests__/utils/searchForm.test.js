import { NO_FILTERS, searchesFor } from '../../main/utils/searchForm';

test.each([
  ['nothing stored', undefined],
  ['a cleared form', NO_FILTERS],
  ['a form with nothing filled in', { anyField: '', singleChapter: false, fandoms: [], canonicalTagName: null, ...NO_FILTERS }],
  ['no order', { sortBy: '', sortDirection: '' }],
])('asks for nothing: %s', (_name, preset) => expect(searchesFor(preset)).toBe(false));

test.each([
  ['a word', { ...NO_FILTERS, anyField: 'tea' }],
  ['a tag', { ...NO_FILTERS, additionalTags: [{ id: 'x', name: 'Fluff' }] }],
  ['a tag page', { ...NO_FILTERS, canonicalTagName: 'Fluff' }],
  ['one chapter', { ...NO_FILTERS, singleChapter: true }],
  ['another order', { ...NO_FILTERS, sortBy: 'kudos_count' }],
])('asks for %s', (_name, preset) => expect(searchesFor(preset)).toBe(true));
