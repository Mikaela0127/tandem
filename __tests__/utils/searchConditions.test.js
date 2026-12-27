import { conditionsOf, orderText, summaryOf } from '../../main/utils/searchConditions';
import { searchOptions } from '../../main/utils/searchOptions';
import { EMPTY_FORM, normalizeForm, searchesFor } from '../../main/utils/searchForm';
import { OLD_FORMS, SEARCH_FORMS } from '../helpers/searchForms';
import { t } from '../helpers/english';

const tag = name => ({ id: `custom-${name}`, name });
const texts = form => conditionsOf(form, t).map(condition => condition.text);

describe.each([...SEARCH_FORMS, ...OLD_FORMS])('%s', (_name, stored) => {
  const form = normalizeForm(stored);
  test('nothing that is searched for goes unsaid', () => {
    expect(conditionsOf(form, t).length > 0).toBe(searchesFor(form));
  });
  test('each condition can be taken away by itself, and all of them together', () => {
    const conditions = conditionsOf(form, t);
    expect(new Set(conditions.map(({ key }) => key)).size).toBe(conditions.length);
    for (const gone of conditions) {
      const left = conditionsOf(gone.remove(form), t).map(({ key }) => key);
      expect(left).toEqual(conditions.map(({ key }) => key).filter(key => key !== gone.key));
    }
    expect(conditions.reduce((rest, { remove }) => remove(rest), form)).toEqual(EMPTY_FORM);
  });
});

test('the conditions in words as they were typed, in the order of the form', () => {
  expect(
    texts({
      canonicalTagName: '斗罗大陆 | Douluo Dalu',
      anyField: '“slow burn”',
      title: 'Howl’s Castle',
      date: '2023-06-30 - 2023-01-01',
      completionStatus: 'T',
      crossoverStatus: 'F',
      singleChapter: true,
      wordCount: '>10000',
      language: 'zh',
      fandoms: [tag('Original Work')],
      rating: '13',
      warnings: ['18'],
      categories: ['23', '21', '24'],
      relationships: [tag('A/B')],
      excludedCharacters: [tag('C')],
      excludedWarnings: ['Major Character Death'],
      hits: '24',
      kudos: '>100',
    }),
  ).toEqual([
    '斗罗大陆 | Douluo Dalu',
    'Any Field: “slow burn”',
    'Title: Howl’s Castle',
    'Date: 2023-06-30 - 2023-01-01',
    'Complete works only',
    'Exclude crossovers',
    'Single Chapter',
    'Word Count: >10000',
    'Language: 中文-普通话 國語',
    'Original Work',
    'Rating: Explicit',
    'Major Character Death',
    'M/M',
    'Gen',
    'Categories: Other',
    'A/B',
    'C',
    'Major Character Death',
    'Hits: 24',
    'Kudos: >100',
  ]);
});

test('only an unusual order is a condition', () => {
  expect(texts({ anyField: 'tea' })).toEqual(['Any Field: tea']);
  expect(texts({ sortBy: 'hits' })).toEqual(['Sort: Hits']);
  expect(texts({ sortDirection: 'asc' })).toEqual(['Sort: Date Updated, Ascending']);
  // Back to the usual order, in one step.
  const form = normalizeForm({ sortBy: 'hits', sortDirection: 'asc' });
  expect(conditionsOf(form, t)[0].remove(form)).toEqual(EMPTY_FORM);
});

test('a value this version does not know is shown as it is', () => {
  expect(texts({ language: 'xx', warnings: ['99'], sortBy: 'new' })).toEqual(['Language: xx', '99', 'Sort: new']);
});

test('taking a condition away leaves alone what was changed since', () => {
  const shown = conditionsOf({ wordCount: '>10', title: 'A', additionalTags: [tag('Fluff')], sortBy: 'hits' }, t);
  const without = (field, form) => shown.find(condition => condition.field === field).remove(form);
  const edited = normalizeForm({ wordCount: '>99', title: 'A', additionalTags: ['fluff', 'Angst'], sortBy: 'kudos_count' });
  expect(without('wordCount', edited)).toEqual(edited);
  expect(without('sortBy', edited)).toEqual(edited);
  expect(without('title', edited)).toEqual({ ...edited, title: '' });
  expect(without('additionalTags', edited).additionalTags.map(({ name }) => name)).toEqual(['Angst']);
});

test('what a closed section says', () => {
  const form = normalizeForm({
    completionStatus: 'T', wordCount: '>10000', rating: '13', characters: [tag('Tang San')],
    excludedWarnings: ['Major Character Death'],
  });
  const conditions = conditionsOf(form, t);
  const says = section => summaryOf(section, conditions, form, t);
  expect(says('info')).toBe('Complete works only · Word Count: >10000');
  expect(says('tags')).toBe('Rating: Explicit · Tang San');
  expect(says('exclude')).toBe('Major Character Death');
  expect(says('stats')).toBe('');
  // The order is always said: it is what the reader looks for there.
  expect(says('options')).toBe('Date Updated, Descending');
  expect(orderText({ sortBy: 'hits', sortDirection: 'asc' }, t)).toBe('Hits, Ascending');
});

test('every list of the form has each value once, and one name for it', () => {
  for (const [field, options] of Object.entries(searchOptions(t))) {
    const values = options.map(({ value }) => value);
    expect([field, new Set(values).size]).toEqual([field, values.length]);
    expect(options.every(({ label }) => typeof label === 'string' && label)).toBe(true);
  }
});
