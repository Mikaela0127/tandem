// A work fetched again updates the chapters it has, whichever AO3 page listed them.
import getUrl from '../main/web/requestManager';
import { fetchChapters } from '../main/web/worksScreen/fetchChapters';
import { ChapterDAO } from '../main/storage/dao/ChapterDAO';

jest.mock('../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../main/downloads/DownloadQueue', () => ({ addToDownloadQueue: jest.fn() }));
jest.mock('../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}) }));

test('chapters from the index page are matched with the stored ones', async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  getUrl.mockResolvedValue(`<html><body><ol class="chapter index group">
<li><a href="/works/7/chapters/11">1. One</a> <span class="datetime">(2026-01-02)</span></li>
<li><a href="/works/7/chapters/12">2. Two</a> <span class="datetime">(2026-01-09)</span></li>
</ol></body></html>`);
  const stored = [{ id: 11, workId: '7', number: 1, name: '1. One', date: 1 }];
  const run = [];
  const db = {
    executeSql: async () => [{ rows: { length: stored.length, item: i => stored[i] } }],
    transaction: async work => work({ executeSql: (sql, params) => /^[A-Z ]+ chapters /.test(sql) && run.push([sql.split(' ')[0], params]) }),
  };
  const chapters = (await fetchChapters('7')).map((ch, i) => ({ ...ch, number: i + 1, date: 2 }));
  await new ChapterDAO(db).syncChaptersForWork('7', chapters, false);
  expect(run).toEqual([
    ['UPDATE', [1, '1. One', 2, 11]],
    ['INSERT', [12, '7', 2, '2. Two', 2]],
  ]);
});
