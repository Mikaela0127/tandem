// The address a search of the form is sent to: a search and the page of a tag build their own.
import { fetchFilteredWorks } from '../../main/web/browse/fetchWorks';
import { fetchTagWorks } from '../../main/web/browse/fetchTagsWorks';
import getUrl from '../../main/web/requestManager';
import { toSearch } from '../../main/utils/searchForm';
import { OLD_FORMS, SEARCH_FORMS } from '../helpers/searchForms';

jest.mock('../../main/web/requestManager', () => ({
  __esModule: true,
  default: jest.fn(async () => '<html><body><div id="main"><ol></ol></div></body></html>'),
}));

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => console.log.mockRestore());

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
