// The search on show and the draft of it in the filter form: who changes which, and when AO3
// is asked. One test for each line of the table in the design, and the races.
import { EMPTY_FORM, normalizeForm } from '../../main/utils/searchForm';
import { conditionsOf } from '../../main/utils/searchConditions';

const t = key => key;
const mockAlert = jest.fn();
const mockDismiss = jest.fn();
jest.mock('react-native', () => ({
  Alert: { alert: (...said) => mockAlert(...said) },
  Keyboard: { dismiss: () => mockDismiss() },
}));
jest.mock('i18next', () => ({ t: require('../helpers/english').t }));
let mockStored;
let mockCheckTag;

/** The module as the app has it after a start. */
const load = (tablet = false) => {
  let search;
  jest.isolateModules(() => {
    jest.doMock('react', () => ({ useSyncExternalStore: (_subscribe, read) => read() }));
    jest.doMock('../../main/utils/tablet', () => ({ IS_TABLET: tablet }));
    jest.doMock('../../main/web/other/tagUtils', () => ({ checkTagCanonical: tag => mockCheckTag(tag) }));
    jest.doMock('../../main/storage/jsonSearches', () => ({
      getTempPreset: async () => mockStored,
      setTempPreset: jest.fn(async stored => { mockStored = stored; }),
    }));
    search = {
      ...require('../../main/utils/currentSearch'),
      ...require('../../main/web/ao3Pace'),
      stored: require('../../main/storage/jsonSearches').setTempPreset,
    };
  });
  return {
    ...search,
    applied: () => search.useSearch().form,
    draft: () => search.useDraft(),
    number: () => search.useSearch().number,
    remove: field =>
      search.removeCondition(conditionsOf(search.useSearch().form, t).find(condition => condition.field === field)),
  };
};
const form = fields => normalizeForm(fields);
const names = tags => tags.map(({ name }) => name);
/** AO3 answers the question about a tag with this status. */
const refuse = status => async () => {
  throw Object.assign(new Error(`status ${status}`), { response: { status } });
};

beforeEach(() => {
  jest.useFakeTimers();
  mockAlert.mockClear();
  mockStored = null;
  mockCheckTag = async tag => ({ isCanonical: tag.includes('|') });
});
afterEach(() => jest.useRealTimers());

describe('who changes what', () => {
  test('a search from elsewhere has nothing of the one before, on show and in the form', () => {
    const search = load();
    search.runSearch({ title: 'A', canonicalTagName: 'B | C', wordCount: '>1' });
    search.editDraft({ kudos: '>5' });
    search.typeTag('fandoms', 'half');
    expect(search.runSearch({ additionalTags: ['D'], typed: 'd' })).toBe(true);
    expect(search.applied()).toEqual(form({ additionalTags: ['D'], typed: 'd' }));
    expect(search.draft()).toEqual({ form: search.applied(), typing: {} });
    expect(mockStored.preset).toEqual(search.applied());
  });

  test('a tag with a page of its own is searched there, any other as a tag of the works', async () => {
    const search = load();
    search.runSearch({ title: 'A' });
    await search.runTagSearch('B | C', { typed: 'b' });
    expect(search.applied()).toEqual(form({ canonicalTagName: 'B | C', typed: 'b' }));
    await search.runTagSearch('D');
    expect(search.applied()).toEqual(form({ additionalTags: ['D'] }));
    mockCheckTag = refuse(404);
    await search.runTagSearch('E | F');
    expect(search.applied()).toEqual(form({ additionalTags: ['E | F'] }));
    expect(mockAlert).not.toHaveBeenCalled();
  });

  test('a synonym is searched on the page of its main tag, which everything then has', async () => {
    const search = load();
    mockCheckTag = jest.fn(async () => ({ isCanonical: false, canonicalFor: 'B | C' }));
    expect(await search.runTagSearch('C', { typed: 'c' })).toBe(true);
    expect(search.applied()).toEqual(form({ canonicalTagName: 'B | C', typed: 'c' }));
    expect(search.draft()).toEqual({ form: search.applied(), typing: {} });
    expect(mockStored.preset).toEqual(search.applied());
    // The main tag of a synonym is one for certain.
    expect(mockCheckTag.mock.calls).toEqual([['C']]);
  });

  test('a preset picked in the form changes the list only with the search', () => {
    const search = load();
    search.runSearch({ title: 'A' });
    const before = search.useSearch();
    search.typeTag('fandoms', 'half');
    search.loadDraft({ creator: 'B' });
    expect(search.useSearch()).toBe(before);
    expect(search.draft()).toEqual({ form: form({ creator: 'B' }), typing: {} });
    search.searchDraft();
    expect(search.applied()).toEqual(form({ creator: 'B' }));
  });

  test('edits wait for the search, which takes a typed tag along', () => {
    const search = load();
    search.runSearch({ title: 'A' });
    const before = search.useSearch();
    search.editDraft({ title: 'B ', fandoms: [{ id: 1, name: 'C' }] });
    search.typeTag('fandoms', ' D ');
    search.typeTag('excludedCharacters', 'E');
    search.typeTag('characters', ' ');
    expect(search.useSearch()).toBe(before);
    expect(search.searchDraft()).toBe(true);
    const { title, fandoms, excludedCharacters, characters } = search.applied();
    expect([title, names(fandoms), names(excludedCharacters), characters]).toEqual(['B', ['C', 'D'], ['E'], []]);
    expect(search.draft()).toEqual({ form: search.applied(), typing: {} });
  });

  test('a condition taken away is gone from the form too, whose other edits stay', () => {
    const search = load();
    search.runSearch({ title: 'A', wordCount: '>1' });
    search.editDraft({ creator: 'B' });
    search.typeTag('fandoms', 'half');
    search.remove('title');
    expect(search.applied()).toEqual(form({ wordCount: '>1' }));
    expect(search.draft()).toEqual({ form: form({ wordCount: '>1', creator: 'B' }), typing: { fandoms: 'half' } });
    // Also the edits made before the list follows.
    search.editDraft({ kudos: '>5' });
    search.typeTag('characters', 'also');
    jest.runAllTimers();
    expect(search.number()).toBeGreaterThan(1);
    expect(search.draft()).toEqual({
      form: form({ wordCount: '>1', creator: 'B', kudos: '>5' }),
      typing: { fandoms: 'half', characters: 'also' },
    });
  });

  test('clearing empties both', () => {
    const search = load();
    search.runSearch({ title: 'A', typed: 'a' });
    search.editDraft({ creator: 'B' });
    search.typeTag('fandoms', 'half');
    search.clearSearch();
    expect(search.applied()).toEqual(EMPTY_FORM);
    expect(search.draft()).toEqual({ form: EMPTY_FORM, typing: {} });
    expect(mockStored.preset).toEqual(EMPTY_FORM);
  });

  test('clearing a form over the newest works does not ask for these again', () => {
    const search = load();
    const before = search.useSearch();
    search.editDraft({ creator: 'B' });
    search.clearSearch();
    expect(search.useSearch()).toBe(before);
    expect(search.draft().form).toEqual(EMPTY_FORM);
  });

  test('clearing wins over a tag that is still being looked up, and over the removal of the last condition', async () => {
    const search = load();
    const slow = search.runTagSearch('A | B');
    search.clearSearch();
    expect(await slow).toBe(false);
    expect(search.applied()).toEqual(EMPTY_FORM);
    search.runSearch({ title: 'A' });
    const before = search.number();
    search.remove('title');
    search.clearSearch();
    expect(search.useSearch()).toMatchObject({ form: EMPTY_FORM, waiting: false });
    const cleared = search.number();
    expect(cleared).toBeGreaterThan(before);
    jest.runAllTimers();
    expect(search.number()).toBe(cleared);
  });
});

describe('a tag that is no main tag any more', () => {
  test('gives way to its main tag everywhere, without another search', () => {
    const search = load();
    search.runSearch({ title: 'A', canonicalTagName: 'B', typed: 'b' });
    search.editDraft({ creator: 'C' });
    search.typeTag('fandoms', 'half');
    const before = search.number();
    search.moveTag('B', 'B | D');
    const moved = { title: 'A', canonicalTagName: 'B | D', typed: 'b' };
    expect(search.useSearch()).toMatchObject({ form: form(moved), number: before, waiting: false });
    expect(search.draft()).toEqual({ form: form({ ...moved, creator: 'C' }), typing: { fandoms: 'half' } });
    expect(mockStored.preset).toEqual(form(moved));
  });

  test('stays away once a condition is taken away while AO3 answers', () => {
    const search = load();
    search.runSearch({ title: 'A', canonicalTagName: 'B' });
    search.remove('title');
    search.moveTag('B', 'B | D');
    jest.runAllTimers();
    expect(search.applied()).toEqual(form({ canonicalTagName: 'B | D' }));
    expect(mockStored.preset).toEqual(search.applied());
  });

  test('is one of the tags asked for by name if it is no synonym either, and the typed words stay with it', () => {
    const search = load();
    search.runSearch({ title: 'A', canonicalTagName: 'B', additionalTags: ['C'], typed: 'b' });
    search.editDraft({ creator: 'D' });
    search.moveTag('B', null);
    const moved = { title: 'A', additionalTags: ['B', 'C'], typed: 'b' };
    expect(search.applied()).toEqual(form(moved));
    expect(search.draft().form).toEqual(form({ ...moved, creator: 'D' }));
    expect(mockStored.preset).toEqual(form(moved));
    search.remove('title');
    expect(search.applied().typed).toBe('b');
    search.remove('additionalTags');
    expect(search.applied()).toEqual(form({ additionalTags: ['C'] }));
  });

  test('says nothing about a search that has come since', () => {
    const search = load();
    search.runSearch({ canonicalTagName: 'C' });
    const before = [search.useSearch().form, search.draft().form];
    search.moveTag('B', 'B | D');
    expect([search.useSearch().form, search.draft().form]).toEqual(before);
    expect(search.stored).toHaveBeenCalledTimes(1);
  });
});

describe('a start of the app', () => {
  const last = { timestamp: 1, preset: { title: 'A', additionalTags: ['plain'] } };

  test('a phone begins with nothing, and reads nothing', async () => {
    mockStored = last;
    const search = load();
    expect(search.useSearch()).toMatchObject({ form: EMPTY_FORM, ready: true });
    await search.restoreSearch();
    expect(search.applied()).toEqual(EMPTY_FORM);
  });

  test('a tablet begins with its last search, also in the form', async () => {
    mockStored = last;
    const search = load(true);
    expect(search.useSearch().ready).toBe(false);
    await search.restoreSearch();
    expect(search.useSearch()).toMatchObject({ form: form(last.preset), ready: true });
    expect(search.draft().form).toEqual(form(last.preset));
    expect(search.stored).not.toHaveBeenCalled();
  });

  test('nothing stored, or nothing of use', async () => {
    for (const stored of [null, {}, { preset: 'broken' }]) {
      const search = load(true);
      mockStored = stored;
      await search.restoreSearch();
      expect(search.useSearch()).toMatchObject({ form: EMPTY_FORM, ready: true });
    }
  });

  test('which finds this module as it was left begins anew', async () => {
    const search = load(true);
    search.runSearch({ title: 'before', wordCount: '>1' }, { firstPage: {} });
    let answer;
    mockCheckTag = () => new Promise(resolve => { answer = resolve; });
    const slow = search.runTagSearch('before');
    search.remove('title');
    search.typeTag('fandoms', 'half');
    // A backup was restored.
    mockStored = last;
    search.forgetSearch();
    expect(search.useSearch()).toMatchObject({ form: EMPTY_FORM, waiting: false, ready: false });
    expect(search.draft()).toEqual({ form: EMPTY_FORM, typing: {} });
    expect(search.takeFirstPage()).toBeUndefined();
    jest.runAllTimers();
    answer({ isCanonical: true });
    await slow;
    expect(mockStored).toBe(last);
    await search.restoreSearch();
    expect(search.applied()).toEqual(form(last.preset));
  });

  test('a search that started meanwhile wins over the last one', async () => {
    mockStored = last;
    const search = load(true);
    const reading = search.restoreSearch();
    search.runSearch({ creator: 'B' });
    await reading;
    expect(search.applied()).toEqual(form({ creator: 'B' }));
  });
});

test('a search ends the typing before the list and the form change', () => {
  const search = load();
  search.runSearch({ title: 'A', creator: 'B' });
  const onShow = [];
  mockDismiss.mockImplementation(() => onShow.push(search.applied().title));
  search.remove('title');
  search.runSearch({ title: 'C' });
  search.clearSearch();
  mockDismiss.mockReset();
  expect(onShow).toEqual(['A', '', 'C']);
});

describe('newest wins', () => {
  const answers = {};
  beforeEach(() => {
    mockCheckTag = tag => new Promise(resolve => { answers[tag] = () => resolve({ isCanonical: true }); });
  });

  test('of two tags the one tapped last, whichever AO3 answers first', async () => {
    for (const order of [['A', 'B'], ['B', 'A']]) {
      const search = load();
      const runs = { A: search.runTagSearch('A'), B: search.runTagSearch('B') };
      for (const tag of order) {
        answers[tag]();
        await runs[tag];
      }
      expect([await runs.A, await runs.B]).toEqual([false, true]);
      expect(search.applied().canonicalTagName).toBe('B');
      expect(search.stored).toHaveBeenCalledTimes(1);
    }
  });

  test('a search started while a tag is looked up stays', async () => {
    const search = load();
    const run = search.runTagSearch('A');
    search.runSearch({ title: 'B' });
    answers.A();
    expect(await run).toBe(false);
    expect(search.applied()).toEqual(form({ title: 'B' }));
  });

  test('a tag tapped while a removal waits: the removal asks for nothing', async () => {
    const search = load();
    search.runSearch({ title: 'A', creator: 'B' });
    search.remove('title');
    const run = search.runTagSearch('A');
    jest.runAllTimers();
    expect(search.stored).toHaveBeenCalledTimes(1);
    answers.A();
    expect(await run).toBe(true);
    expect(search.useSearch()).toMatchObject({ waiting: false, form: form({ canonicalTagName: 'A' }) });
  });

  test('a tag that nobody waits for any more changes nothing, but the removal before it still comes', async () => {
    const search = load();
    search.runSearch({ title: 'A', creator: 'B' });
    const before = search.useSearch();
    const tap = async () => {
      let wanted = true;
      const run = search.runTagSearch('A', { wanted: () => wanted });
      wanted = false;
      answers.A();
      return run;
    };
    expect(await tap()).toBe(false);
    expect(search.useSearch()).toBe(before);
    search.remove('title');
    expect(await tap()).toBe(false);
    expect(search.useSearch()).toMatchObject({ waiting: false, form: form({ creator: 'B' }) });
    expect(search.number()).toBeGreaterThan(before.number);
  });

  test('a condition taken away while a tag is looked up: the tag is given up', async () => {
    const search = load();
    search.runSearch({ title: 'A', creator: 'B' });
    const run = search.runTagSearch('A');
    search.remove('title');
    answers.A();
    expect(await run).toBe(false);
    jest.runAllTimers();
    expect(search.applied()).toEqual(form({ creator: 'B' }));
  });
});

describe('a tag that AO3 could not be asked about', () => {
  const paused = ({ RateLimitedError }) => async () => {
    throw new RateLimitedError(Date.now() + 5 * 60 * 1000);
  };
  const offline = async () => {
    throw new TypeError('Network request failed');
  };

  test.each([
    ['AO3 asked for a pause', paused, 'Too many requests from this network. Try again in about 5 min.'],
    ['no network', () => offline, ''],
    ['AO3 is overloaded', () => refuse(503), ''],
    ['AO3 refuses the page', () => refuse(403), ''],
  ])('changes nothing, is told of, and is asked about again at the next tap: %s', async (_name, check, more) => {
    const search = load();
    search.runSearch({ title: 'A' });
    search.editDraft({ creator: 'B' });
    const before = [search.useSearch(), search.useDraft(), mockStored];
    mockCheckTag = check(search);
    expect(await search.runTagSearch('A | B', { typed: 'a' })).toBe(false);
    expect([search.useSearch(), search.useDraft(), mockStored]).toEqual(before);
    expect(mockAlert.mock.calls).toEqual([['Search failed: A | B', more, [{ text: 'OK' }]]]);
    mockCheckTag = async () => ({ isCanonical: true });
    expect(await search.runTagSearch('A | B', { typed: 'a' })).toBe(true);
    expect(search.applied()).toEqual(form({ canonicalTagName: 'A | B', typed: 'a' }));
  });

  test('is not worth a word to who has gone on or searched for something else', async () => {
    const search = load();
    mockCheckTag = offline;
    expect(await search.runTagSearch('A | B', { wanted: () => false })).toBe(false);
    const run = search.runTagSearch('A | B');
    search.runSearch({ title: 'C' });
    expect(await run).toBe(false);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(search.applied()).toEqual(form({ title: 'C' }));
  });

  test('does not hold up the removal of a condition just before', async () => {
    const search = load();
    search.runSearch({ title: 'A', creator: 'B' });
    const before = search.number();
    search.remove('title');
    mockCheckTag = offline;
    expect(await search.runTagSearch('A | B')).toBe(false);
    expect(search.useSearch()).toMatchObject({ waiting: false, form: form({ creator: 'B' }) });
    expect(search.number()).toBeGreaterThan(before);
    expect(mockStored.preset).toEqual(form({ creator: 'B' }));
  });
});

test('several conditions taken away one after the other are one search', () => {
  const search = load();
  search.runSearch({ title: 'A', creator: 'B', wordCount: '>1', kudos: '>2' });
  const shown = search.number();
  for (const field of ['title', 'creator', 'wordCount']) {
    search.remove(field);
    jest.advanceTimersByTime(700);
    expect(search.useSearch()).toMatchObject({ waiting: true, number: shown });
  }
  expect(search.applied()).toEqual(form({ kudos: '>2' }));
  expect(search.stored).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(100);
  expect(search.useSearch().waiting).toBe(false);
  expect(search.number()).toBeGreaterThan(shown);
  expect(search.stored).toHaveBeenCalledTimes(2);
  expect(mockStored.preset).toEqual(form({ kudos: '>2' }));
});

test('works handed over with a search are taken once, and never by a later search', () => {
  const search = load();
  search.runSearch({ anyField: 'a' }, { firstPage: 'works of a' });
  expect(search.takeFirstPage()).toBe('works of a');
  expect(search.takeFirstPage()).toBeUndefined();
  search.runSearch({ anyField: 'a' }, { firstPage: 'works of a' });
  search.runSearch({ anyField: 'b' });
  expect(search.takeFirstPage()).toBeUndefined();
  search.runSearch({ anyField: 'a', title: 'c' }, { firstPage: 'works of a' });
  search.remove('title');
  jest.runAllTimers();
  expect(search.takeFirstPage()).toBeUndefined();
});

describe('the words of the search box', () => {
  const typed = search => search.applied().typed;

  test('stay while the list still has what they led to', () => {
    const search = load();
    search.runSearch({ anyField: 'tea', sortBy: 'hits', typed: 'tea' });
    search.editDraft({ wordCount: '>1' });
    search.searchDraft();
    search.remove('sortBy');
    expect(typed(search)).toBe('tea');
    search.remove('anyField');
    expect(typed(search)).toBe('');
  });

  test.each([
    ['the page of a tag', { canonicalTagName: 'Tea | Cha' }, 'canonicalTagName'],
    ['a tag', { additionalTags: ['Tea time'] }, 'additionalTags'],
  ])('go with %s', (_name, fields, field) => {
    const search = load();
    search.runSearch({ ...fields, typed: 'tea' });
    search.editDraft({ anyField: 'cup', additionalTags: [...search.draft().form.additionalTags, { id: 1, name: 'Milk' }] });
    search.searchDraft();
    expect(typed(search)).toBe('tea');
    search.remove(field);
    expect(typed(search)).toBe('');
  });

  test('go when the words are changed in the form, when a preset takes their place, and with the last condition', () => {
    const search = load();
    const start = fields => search.runSearch({ ...fields, typed: 'tea' });
    start({ anyField: 'tea' });
    search.editDraft({ anyField: 'coffee' });
    search.searchDraft();
    expect(typed(search)).toBe('');
    start({ canonicalTagName: 'Tea | Cha' });
    search.loadDraft({ title: 'B' });
    search.searchDraft();
    expect(typed(search)).toBe('');
    start({ rating: '10' }); // a preset that the words found by its name
    search.remove('rating');
    expect(typed(search)).toBe('');
  });
});

test('listeners hear of a change until they leave', () => {
  let subscribe;
  jest.isolateModules(() => {
    jest.doMock('react', () => ({ useSyncExternalStore: listen => { subscribe = listen; } }));
    jest.doMock('../../main/utils/tablet', () => ({ IS_TABLET: false }));
    jest.doMock('../../main/web/other/tagUtils', () => ({}));
    jest.doMock('../../main/storage/jsonSearches', () => ({ setTempPreset: async () => {} }));
    const { runSearch, useSearch } = require('../../main/utils/currentSearch');
    useSearch();
    const listener = jest.fn();
    const leave = subscribe(listener);
    runSearch({ title: 'A' });
    expect(listener).toHaveBeenCalledTimes(1);
    leave();
    runSearch({ title: 'B' });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
