import { EMPTY_FORM, normalizeForm, searchesFor, tagForm, toSearch } from '../../main/utils/searchForm';
import { OLD_FORMS, SEARCH_FORMS } from '../helpers/searchForms';

test.each([
  ['nothing stored', undefined],
  ['a cleared form', EMPTY_FORM],
  ['the words of the search box', { ...EMPTY_FORM, typed: 'tea' }],
  ['no order', { sortBy: '', sortDirection: '' }],
])('asks for nothing: %s', (_name, form) => {
  expect(searchesFor(form)).toBe(false);
  expect(toSearch(form)).toEqual({ tagName: null, filters: {} });
});

test.each([
  ['a word', { anyField: 'tea' }],
  ['a tag', { additionalTags: [{ id: 'x', name: 'Fluff' }] }],
  ['a tag page', { canonicalTagName: 'Fluff' }],
  ['one chapter', { singleChapter: true }],
  ['another order', { sortBy: 'kudos_count' }],
])('asks for %s', (_name, form) => expect(searchesFor({ ...EMPTY_FORM, ...form })).toBe(true));

test.each([...SEARCH_FORMS, ...OLD_FORMS])('%s', (_name, form, tagName, filters) => {
  const search = toSearch(form);
  expect(search.tagName).toBe(tagName);
  // The order counts, too: two pages of one list must have the same address.
  expect(Object.entries(search.filters)).toEqual(Object.entries(filters));
  // As it is stored and read again.
  expect(toSearch(JSON.parse(JSON.stringify(normalizeForm(form))))).toEqual(search);
});

test('the newest works are one page; those after it come from a search for all works', () => {
  expect(toSearch(EMPTY_FORM, 2)).toEqual({
    tagName: null,
    filters: { 'work_search[sort_column]': 'revised_at', 'work_search[sort_direction]': 'desc' },
  });
});

test('a stored form gets every field, tags once and with a name', () => {
  const form = normalizeForm({
    anyField: ' tea ',
    rating: null,
    fandoms: ['A', { name: 'a' }, { id: 7, name: ' B ' }, null, { id: 8 }, ''],
    characters: 'broken',
    warnings: 'broken',
    categories: [null, '23', ''],
    hits: 1000,
    canonicalTagName: ' C ',
    typed: ' tea ',
    language: undefined,
    old: 'field',
  });
  expect(Object.keys(form).sort()).toEqual(Object.keys(EMPTY_FORM).sort());
  expect(form).toEqual({
    ...EMPTY_FORM,
    anyField: 'tea',
    fandoms: [{ id: 'custom-A', name: 'A' }, { id: 7, name: 'B' }],
    categories: ['23'],
    hits: '1000',
    canonicalTagName: 'C',
    typed: 'tea',
  });
});

test('a form made of tags holds nothing but these', () => {
  expect(tagForm({ page: 'A' })).toEqual({ ...EMPTY_FORM, canonicalTagName: 'A' });
  expect(tagForm({ included: ['B'], excluded: ['C'] })).toEqual({
    ...EMPTY_FORM,
    additionalTags: [{ id: 'custom-B', name: 'B' }],
    excludedAdditionalTags: [{ id: 'custom-C', name: 'C' }],
  });
});
