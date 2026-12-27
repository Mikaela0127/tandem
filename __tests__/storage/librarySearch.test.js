// The search in the reader's own library. Runs on real SQLite, whose LIKE says what is found.
import { phoneDb } from '../helpers/phoneDb';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));

let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

const { database } = require('../../main/storage/DatabaseManager');
const { LibraryDAO } = require('../../main/storage/dao/LibraryDAO');
const { WorkDAO } = require('../../main/storage/dao/WorkDAO');

let library;
beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await database.close();
  mockDb = phoneDb();
  const db = await database.open();
  library = new LibraryDAO(db);
  const works = [
    ["Howl's Moving Castle", ["It's Complicated"]],
    ['Howl’s Other Castle', ['It’s Always Sunny']],
    ['Howls in the Castle', ['Its Own Tag']],
  ];
  for (const [i, [title, tags]] of works.entries()) {
    await new WorkDAO(db).add({ id: String(i), title, author: 'someone', tags, warnings: [] });
    await library.add(String(i));
  }
});
afterEach(() => jest.restoreAllMocks());

test.each(["howl's", 'howl’s', 'howl‘s', "it's", 'it’s'])(
  '%s finds works with either apostrophe, and counts them',
  async words => {
    const found = await library.search(words, 1, 20, 'alphabetical');
    expect(found.map(({ work }) => work.title)).toEqual(["Howl's Moving Castle", 'Howl’s Other Castle']);
    expect(await library.getSearchCount(words)).toBe(2);
  },
);
