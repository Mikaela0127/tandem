import { EMPTY_FORM, normalizeForm, searchesFor, tagForm, toSearch, withTypedTags } from '../../main/utils/searchForm';
import { searchOptions } from '../../main/utils/searchOptions';
import { t } from '../helpers/english';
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
  ['nothing but an exclusion', { excludedRatings: ['Explicit'] }],
])('asks for %s', (_name, form) => expect(searchesFor({ ...EMPTY_FORM, ...form })).toBe(true));

test.each([...SEARCH_FORMS, ...OLD_FORMS])('%s', (_name, form, tagName, filters) => {
  const search = toSearch(form);
  expect(search.tagName).toBe(tagName);
  // The order counts, too: two pages of one list must have the same address.
  expect(Object.entries(search.filters)).toEqual(Object.entries(filters));
  // As it is stored and read again.
  expect(toSearch(JSON.parse(JSON.stringify(normalizeForm(form))))).toEqual(search);
});

// AO3 looks excluded tags up by name, and a wrong name excludes nothing without a word. These are its own
// (otwarchive, config/config.yml: RATING_..._TAG_NAME, WARNING_..._TAG_NAME); a comma ends a name.
test('every rating and warning of the form is excluded by the name of its tag', () => {
  const { excludedRatings, excludedWarnings } = searchOptions(t);
  const all = options => options.map(({ value }) => value);
  const { filters } = toSearch({ excludedRatings: all(excludedRatings), excludedWarnings: all(excludedWarnings) });
  expect(filters['work_search[excluded_tag_names]'].split(',')).toEqual([
    'Not Rated',
    'General Audiences',
    'Teen And Up Audiences',
    'Mature',
    'Explicit',
    'Choose Not To Use Archive Warnings',
    'Graphic Depictions Of Violence',
    'Major Character Death',
    'No Archive Warnings Apply',
    'Rape/Non-Con',
    'Underage Sex',
  ]);
});

describe('a date', () => {
  const asked = date => {
    const { filters } = toSearch({ date });
    return ['revised_at', 'date_from', 'date_to'].map(field => filters[`work_search[${field}]`]);
  };

  test.each([
    ['>2023-01-01', '2023-01-01', undefined],
    ['>  2023-01-01', '2023-01-01', undefined],
    ['< 2024-02-29', undefined, '2024-02-29'],
    // That day alone, as a number alone is that number in the other fields.
    ['2023-01-01', '2023-01-01', '2023-01-01'],
    ['2023-01-01 - 2023-06-30', '2023-01-01', '2023-06-30'],
    ['2023-01-01-2023-06-30', '2023-01-01', '2023-06-30'],
    // The days between them are the same either way.
    ['2023-06-30 - 2023-01-01', '2023-01-01', '2023-06-30'],
  ])('that names days goes into the fields AO3 has for them: %s', (date, from, to) => {
    expect(asked(date)).toEqual([undefined, from, to]);
    expect(normalizeForm({ date }).date).toBe(date);
  });

  test.each([
    '7 days ago', '< 2 weeks ago', '1-3 months ago', '2023', '>',
    // These days do not exist: AO3 would leave out the condition, with the good end of a range.
    '>2023-02-30', '2023-02-29', '2023-13-01', '2023-06-01 - 2023-06-31',
    '>2023-01-01 - 2023-06-30', '2023-01-01 - 2023-02-01 - 2023-03-01', '2023-01-01 -',
  ])('that does not goes out as it was typed: %s', date => {
    expect(asked(date)).toEqual([date, undefined, undefined]);
  });
});

test('typed words go out with the straight signs AO3 goes by, and stay in the form as they were typed', () => {
  const typed = { anyField: '“slow burn” don’t ‘tis', title: 'Howl’s “Moving Castle”', creator: 'O’Hara' };
  const tags = { fandoms: ['It’s Always Sunny'], additionalTags: ['“Fluff”'], canonicalTagName: 'Howl’s' };
  const { tagName, filters } = toSearch({ ...typed, ...tags });
  expect(filters).toMatchObject({
    'work_search[query]': '"slow burn" don\'t \'tis',
    // Its words are looked for one by one: a phrase would find nothing.
    'work_search[title]': "Howl's “Moving Castle”",
    'work_search[creators]': "O'Hara",
    // The names of tags are AO3's own.
    'work_search[fandom_names]': 'It’s Always Sunny',
    'work_search[freeform_names]': '“Fluff”',
  });
  expect(tagName).toBe('Howl’s');
  expect(normalizeForm({ ...typed, ...tags })).toMatchObject(typed);
});

// Apple's keyboards put in the curly one. AO3 has no tag of that name: the exclusion would do nothing, and nobody say so.
test('a typed tag gets the straight apostrophe, and a chosen one keeps its own', () => {
  const { filters } = toSearch(withTypedTags(EMPTY_FORM, { excludedFandoms: 'Assassin’s Creed，‘Tis' }));
  expect(filters['work_search[excluded_tag_names]']).toBe("Assassin's Creed,'Tis");
  const { additionalTags } = withTypedTags(tagForm({ included: ['Don’t'] }), { additionalTags: 'Howl’s' });
  expect(additionalTags.map(({ name }) => name)).toEqual(['Don’t', "Howl's"]);
});

// As the forms were stored until typed tags got the straight sign: in saved searches, and as a tablet's last search.
describe('a stored tag with a curly apostrophe', () => {
  const typed = name => ({ id: `custom-${name}`, name });
  const picked = name => ({ id: name, name });

  test.each(['fandoms', 'characters', 'relationships', 'excludedFandoms', 'excludedCharacters', 'excludedRelationships'])(
    'gets the straight one where it can only have been typed: %s',
    field => {
      const stored = { [field]: [typed('The Fool’s Errand'), typed('the fool\'s errand'), picked('Howl’s')] };
      const before = JSON.stringify(stored);
      const form = normalizeForm(stored);
      // One of each name, and one that was picked has AO3's own.
      expect(form[field]).toEqual([typed("The Fool's Errand"), picked('Howl’s')]);
      expect(normalizeForm(form)).toEqual(form);
      expect(Object.values(toSearch(stored).filters)).toContain("The Fool's Errand,Howl’s");
      // The saved search itself stays as it is.
      expect(JSON.stringify(stored)).toBe(before);
    },
  );

  // The tags of a work's own page are kept there in the same way, with the sign they have on AO3.
  test.each(['additionalTags', 'excludedAdditionalTags'])('stays where it can be from a work: %s', field => {
    expect(normalizeForm({ [field]: [typed('Don’t')] })[field]).toEqual([typed('Don’t')]);
  });

  test('changes nothing in the words of the reader', () => {
    const words = { anyField: 'don’t', title: 'Howl’s', creator: 'O’Hara', typed: 'Howl’s' };
    expect(normalizeForm({ ...words, fandoms: [typed('Howl’s')] })).toMatchObject(words);
  });
});

// AO3 refuses a search with a single one. The search page asks while the words are being typed.
test('a quotation mark waits for the other one', () => {
  const asked = anyField => toSearch({ anyField }).filters['work_search[query]'];
  expect(asked('“slow bu')).toBe('“slow bu');
  expect(asked('“slow burn” “enemies to')).toBe('"slow burn" “enemies to');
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

describe('a text with commas between its names', () => {
  const custom = name => ({ id: `custom-${name}`, name });

  test.each([
    ['full-width', '甜，虐', ['甜', '虐']],
    ['ideographic', '甜、虐', ['甜', '虐']],
    ['plain', 'Fluff, Angst', ['Fluff', 'Angst']],
    ['all kinds, with nothing between some', ' ，甜、 ,虐，， HE, ', ['甜', '虐', 'HE']],
    ['nothing else', '，、,', []],
    ['the same name twice', 'Fluff，fluff、FLUFF', ['Fluff']],
  ])('is as many tags: %s', (_name, typed, names) => {
    const { additionalTags } = normalizeForm({ additionalTags: [typed] });
    expect(additionalTags).toEqual(names.map(custom));
    expect(normalizeForm({ additionalTags: [{ id: `custom-${typed}`, name: typed }] }).additionalTags).toEqual(additionalTags);
    expect(withTypedTags(EMPTY_FORM, { additionalTags: typed }).additionalTags).toEqual(additionalTags);
  });

  test('adds only the names that are not there yet, and leaves those as they are', () => {
    const form = normalizeForm({ excludedFandoms: [{ id: 7, name: 'Tea' }] });
    expect(withTypedTags(form, { excludedFandoms: 'tea，茶' }).excludedFandoms).toEqual([{ id: 7, name: 'Tea' }, custom('茶')]);
  });
});
