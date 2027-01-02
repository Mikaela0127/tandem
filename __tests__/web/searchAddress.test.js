// The address a search of the form is sent to: a search and the page of a tag build their own.
import { fetchFilteredWorks } from '../../main/web/browse/fetchWorks';
import { fetchTagWorks } from '../../main/web/browse/fetchTagsWorks';
import getUrl from '../../main/web/requestManager';
import { toSearch } from '../../main/utils/searchForm';
import { runSearch, useSearch } from '../../main/utils/currentSearch';
import { OLD_FORMS, SEARCH_FORMS } from '../helpers/searchForms';

jest.mock('../../main/web/requestManager', () => ({
  __esModule: true,
  default: jest.fn(async () => '<html><body><div id="main"><ol></ol></div></body></html>'),
}));

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => console.log.mockRestore());

jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 411, height: 914 }) },
  Keyboard: { dismiss: () => {} },
  Platform: { OS: 'android' },
}));
jest.mock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_subscribe, read) => read() }));
jest.mock('../../main/storage/jsonSearches', () => ({ setTempPreset: async () => {} }));

const FORMS = [...SEARCH_FORMS, ...OLD_FORMS];
/** Name and value of everything that was asked for, in one order. */
const asked = () => {
  const { origin, pathname, searchParams } = new URL(getUrl.mock.lastCall[0]);
  searchParams.delete('commit');
  return { path: origin + pathname, conditions: [...searchParams].map(String).sort() };
};
const conditions = (filters, page) =>
  [
    ...Object.entries(filters).flatMap(([name, value]) => [].concat(value).map(each => `${name},${each}`)),
    ...(page > 1 ? [`page,${page}`] : []),
  ].sort();

describe.each([1, 2])('page %i', page => {
  test.each(FORMS)('of a search: %s', async (_name, form) => {
    const { filters } = toSearch(form, page);
    await fetchFilteredWorks(filters, page);
    expect(asked()).toEqual({
      path: `https://archiveofourown.org/works${Object.keys(filters).length ? '/search' : ''}`,
      conditions: conditions(filters, page),
    });
  });

  test.each(FORMS)('of a tag: %s', async (_name, form) => {
    const { tagName, filters } = toSearch({ ...form, canonicalTagName: 'A/B & C. #D?' }, page);
    await fetchTagWorks(tagName, filters, page);
    expect(asked()).toEqual({
      path: 'https://archiveofourown.org/tags/A*s*B%20*a*%20C*d*%20*h*D*q*/works',
      // There the rating is a list.
      conditions: conditions(filters, page).map(it => it.replace('[rating_ids]', '[rating_ids][]')),
    });
  });
});

// AO3 leads from the works of a synonym to those of its main tag, and drops the whole query on the way.
describe('the tag of a search that is no main tag any more', () => {
  const CONDITIONS = { title: 'tea', wordCount: '>1' };
  const link = (name, words = name) => `<a class="tag" href="/tags/${name}">${words}</a>`;
  const work = id =>
    `<li id="work_${id}" class="work blurb group"><h4 class="heading"><a href="/works/${id}">Tea</a></h4>
      <h5 class="fandoms heading">${link('Another')}</h5></li>`;
  const worksIn = (tag, id) =>
    `<html><body><div id="main"><h2 class="heading">1 - 20 of 1,234 Works in ${tag}</h2>
      <ol class="work index group">${work(id)}</ol></div></body></html>`;
  const search = async (tag, page = 1, more = {}) => {
    const form = { ...CONDITIONS, ...more, canonicalTagName: tag };
    runSearch(form);
    const { tagName, filters } = toSearch(form, page);
    getUrl.mockClear();
    return { filters, found: await fetchTagWorks(tagName, filters, page) };
  };

  test.each([1, 3])('is asked for once more under its main tag, with every condition: page %i', async page => {
    getUrl.mockResolvedValueOnce(worksIn(link('A*s*B%20*a*%20C*d*%20%C3%A9', 'A/B &amp; C. é'), 1));
    // Also if that is not the end of it: no third request.
    getUrl.mockResolvedValueOnce(worksIn(link('Yet%20another'), 2));
    const { filters, found } = await search('Old name', page);
    expect(getUrl).toHaveBeenCalledTimes(2);
    expect(asked()).toEqual({
      path: 'https://archiveofourown.org/tags/A*s*B%20*a*%20C*d*%20%C3%A9/works',
      conditions: conditions(filters, page),
    });
    expect(found.works.map(work => work.id)).toEqual(['2']);
    expect(useSearch().form).toMatchObject({ ...CONDITIONS, canonicalTagName: 'A/B & C. é' });
  });

  test('is known by its new name also when the second answer does not come', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    getUrl.mockResolvedValueOnce(worksIn(link('Main'), 1)).mockRejectedValueOnce(new Error('offline'));
    await expect(search('Old name')).rejects.toThrow('offline');
    expect(useSearch().form.canonicalTagName).toBe('Main');
    error.mockRestore();
  });

  // AO3 then leads to its page about the tag, which has works too, whatever was asked for.
  test.each([1, 3])('is searched for by its name, with every condition, if it is no synonym: page %i', async page => {
    getUrl.mockResolvedValueOnce(`<html><body><div id="main" class="tags-show region" role="main">
      <div class="tag home profile"><div class="primary header module"><h2 class="heading">A/B &amp; C</h2></div>
        <p>This tag belongs to the Additional Tags Category.</p>
        <p>This tag has not been marked common and can't be filtered on (yet).</p>
        <div class="work listbox group"><h3 class="heading">Works which have used it as a tag:</h3>
          <ul class="index group">${work(1)}</ul></div></div></div></body></html>`);
    getUrl.mockResolvedValueOnce(`<html><body><div id="main"><h2 class="heading">Search Results</h2>
      <ol class="work index group">${work(2)}</ol></div></body></html>`);
    const { filters, found } = await search('A/B & C', page, { additionalTags: ['Milk'] });
    expect(getUrl).toHaveBeenCalledTimes(2);
    const byName = { ...filters, 'work_search[freeform_names]': 'A/B & C,Milk' };
    expect(asked()).toEqual({
      path: 'https://archiveofourown.org/works/search',
      conditions: conditions(byName, page),
    });
    expect(found.works.map(({ id }) => id)).toEqual(['2']);
    // The next page asks for the same.
    expect(toSearch(useSearch().form, page)).toEqual({ tagName: null, filters: byName });
  });

  // AO3 answers with its page for what is not there, as it does to a tap on such a tag (runTagSearch).
  const gone = (body = '<div id="main" class="system errors error-404 region" role="main"><h2>Error 404</h2></div>') =>
    Object.assign(new Error('Request failed with status code 404'), {
      response: { status: 404, text: async () => `<html><body>${body}</body></html>` },
    });
  const results = `<html><body><div id="main"><h2 class="heading">Search Results</h2>
    <ol class="work index group">${work(2)}</ol></div></body></html>`;

  describe('because AO3 has no such tag any more', () => {
    beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
    afterEach(() => console.error.mockRestore());

    test.each([1, 3])('is searched for by its name, with every condition: page %i', async page => {
      getUrl.mockRejectedValueOnce(gone()).mockResolvedValueOnce(results);
      const { filters, found } = await search('A/B & C', page, { additionalTags: ['Milk'] });
      expect(getUrl).toHaveBeenCalledTimes(2);
      const byName = { ...filters, 'work_search[freeform_names]': 'A/B & C,Milk' };
      expect(asked()).toEqual({ path: 'https://archiveofourown.org/works/search', conditions: conditions(byName, page) });
      expect(found.works.map(({ id }) => id)).toEqual(['2']);
      // The next page, and the next start of a tablet, ask for the same.
      expect(toSearch(useSearch().form, page)).toEqual({ tagName: null, filters: byName });
    });

    test('is asked for by its name by "Retry" when that search does not come', async () => {
      getUrl.mockRejectedValueOnce(gone()).mockRejectedValueOnce(new Error('offline'));
      await expect(search('Tea')).rejects.toThrow('offline');
      expect(useSearch().form).toMatchObject({ ...CONDITIONS, canonicalTagName: null, additionalTags: [{ name: 'Tea' }] });
    });

    // Of a page in the WebView, while AO3 checks for bots, only the status is known.
    test('is known to be gone by the status alone where there is nothing else', async () => {
      getUrl.mockRejectedValueOnce(Object.assign(new Error('404'), { response: { status: 404 } })).mockResolvedValueOnce(results);
      expect((await search('Tea')).found.works).toHaveLength(1);
    });

    test('changes nothing in a search that the reader has started meanwhile', async () => {
      let fail;
      getUrl.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; })).mockResolvedValueOnce(results);
      const late = search('Tea');
      runSearch({ canonicalTagName: 'Milk' });
      fail(gone());
      await late;
      expect(useSearch().form).toMatchObject({ canonicalTagName: 'Milk', additionalTags: [] });
    });

    test.each([
      ['a page that is not from AO3', gone('<h1>Not found</h1>')],
      ['a fault of AO3', Object.assign(new Error('502'), { response: { status: 502, text: async () => '<div id="main">' } })],
      ['no connection', new TypeError('Network request failed')],
    ])('is not taken to be gone: %s', async (_name, error) => {
      getUrl.mockRejectedValueOnce(error);
      await expect(search('Tea')).rejects.toBe(error);
      expect(getUrl).toHaveBeenCalledTimes(1);
      expect(useSearch().form.canonicalTagName).toBe('Tea');
    });
  });

  test.each([
    ['its own name', 'A/B & C. #D?', link('A*s*B%20*a*%20C*d*%20*h*D*q*', 'A/B &amp; C. #D?')],
    ['typed without its capitals and accents', 'pokemon', link('Pok%C3%A9mon', 'Pokémon')],
    ['a warning, which AO3 shows under another name', 'Choose Not To Use Archive Warnings',
      link('Choose%20Not%20To%20Use%20Archive%20Warnings', 'Creator Chose Not To Use Archive Warnings')],
    ['a heading without a link', 'Tea', 'Tea'],
    ['an address that cannot be read', 'Tea', link('100%', 'Tea')],
  ])('is not taken for one: %s', async (_name, tag, heading) => {
    getUrl.mockResolvedValueOnce(worksIn(heading, 1));
    const { found } = await search(tag);
    expect(getUrl).toHaveBeenCalledTimes(1);
    expect(found.works.map(work => work.id)).toEqual(['1']);
    expect(useSearch().form.canonicalTagName).toBe(tag);
  });
});
