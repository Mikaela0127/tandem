// What a work's page stores for AO3's four-square icons: warning status and category.
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: async () => null }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: jest.fn(async () => ({})) }));
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: jest.fn() }));
jest.mock('../../main/storage/onlyChapter', () => ({ keepOnlyChapter: jest.fn() }));
jest.mock('../../main/web/download/exportWork', () => ({ rememberDownloadLinks: jest.fn() }));

import getUrl from '../../main/web/requestManager';
import { fetchWorkFromWorkID } from '../../main/web/worksScreen/fetchWork';

const NONE = 'No Archive Warnings Apply';
const OPT_OUT = 'Creator Chose Not To Use Archive Warnings';

const tagRow = (type, label, tags) => tags.length === 0 ? '' : `
<dt class="${type} tags">${label}:</dt>
<dd class="${type} tags"><ul class="commas">${tags.map(tag => `<li><a class="tag" href="/tags/x/works">${tag}</a></li>`).join('')}</ul></dd>`;

const page = ({ warnings = [NONE], categories = ['Gen'], status = '', chapters = '1/1' }) => `<html><body>
<dl class="work meta group">
${tagRow('rating', 'Rating', ['Mature'])}
${tagRow('warning', 'Archive Warning', warnings)}
${tagRow('category', 'Category', categories)}
${tagRow('fandom', 'Fandom', ['Some Fandom'])}
<dt class="language">Language:</dt><dd class="language">English</dd>
<dt class="stats">Stats:</dt><dd class="stats"><dl class="stats">
<dt class="published">Published:</dt><dd class="published">2026-01-02</dd>${status}
<dt class="words">Words:</dt><dd class="words">1,234</dd>
<dt class="chapters">Chapters:</dt><dd class="chapters">${chapters}</dd>
</dl></dd>
</dl>
<div id="workskin"><h2 class="title heading">A Title</h2><h3 class="byline heading"><a rel="author" href="/users/a">a</a></h3></div>
</body></html>`;

describe('fetchWorkFromWorkID', () => {
  let workDAO;
  let chapterDAO;
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    workDAO = { get: jest.fn(async () => null), add: jest.fn(async () => {}) };
    chapterDAO = { getChaptersForWork: async () => [], hadOwnIds: async () => false, syncChaptersForWork: jest.fn(async () => {}) };
  });
  afterEach(() => jest.restoreAllMocks());

  async function stored(tags) {
    getUrl.mockResolvedValue(page(tags));
    await fetchWorkFromWorkID('7', workDAO, chapterDAO, true);
    expect(workDAO.add).toHaveBeenCalledTimes(1);
    return workDAO.add.mock.calls[0][0];
  }

  it.each([
    ['a real warning', ['Major Character Death'], 'Yes'],
    ['several real warnings', ['Major Character Death', 'Graphic Depictions Of Violence'], 'Yes'],
    ['a real warning next to the opt-out', [OPT_OUT, 'Major Character Death'], 'Yes'],
    ['no warnings', [NONE], 'No'],
    ['the opt-out', [OPT_OUT], OPT_OUT],
    ['the opt-out with "no warnings"', [OPT_OUT, NONE], OPT_OUT],
  ])('stores the warning status of a work with %s', async (_, warnings, status) => {
    const work = await stored({ warnings });
    expect(work.warningStatus).toBe(status);
    expect(work.warnings).toEqual(warnings);
  });

  it('stores the day of the last update, or of publication when AO3 gives no other', async () => {
    const status = '<dt class="status">Completed:</dt><dd class="status">2026-05-06</dd>';
    expect((await stored({ status })).updated).toBe(Date.UTC(2026, 4, 6));
    workDAO.add.mockClear();
    expect((await stored({})).updated).toBe(Date.UTC(2026, 0, 2));
  });

  it.each([
    ['one category', ['M/M'], 'M/M'],
    ['several categories', ['F/M', 'M/M'], 'F/M, M/M'],
    ['no category', [], 'None'],
  ])('stores %s', async (_, categories, category) => {
    expect((await stored({ categories })).category).toBe(category);
  });

  // AO3 writes "Completed:" for a work of several chapters that has them all; one of a single chapter has no such day.
  it.each([
    ['1/1', 1, 1, 1],
    ['3/3', 3, 3, 1],
    ['1/?', 1, '?', 0],
    ['3/5', 3, 5, 0],
    ['999/1,000', 999, 1000, 0],
    ['1,234/1,234', 1234, 1234, 1],
    ['1,234/?', 1234, '?', 0],
  ])('stores how many chapters there are, and whether these are all: %s', async (chapters, currentChapter, chapterCount, isCompleted) => {
    const menu = '<select id="selected_id"><option value="71">1. One</option></select>';
    getUrl.mockResolvedValue(page({ chapters }).replace('<div id="workskin">', `${menu}<div id="workskin">`));
    await fetchWorkFromWorkID('7', workDAO, chapterDAO, true);
    expect(workDAO.add.mock.calls[0][0]).toMatchObject({ currentChapter, chapterCount, isCompleted });
  });
});
