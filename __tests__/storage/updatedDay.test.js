// The day a work was last updated, of a work put into the library from the menu of its card.
import { phoneDb } from '../helpers/phoneDb';
import { listedBook } from '../../main/utils/workFacts';
import { Work } from '../../main/storage/models/work';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));

let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

const { database } = require('../../main/storage/DatabaseManager');
const { WorkDAO, normalizeWorkData } = require('../../main/storage/dao/WorkDAO');

const DAY = Date.UTC(2021, 2, 3);
const stored = async updated => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await database.close();
  mockDb = phoneDb();
  const works = new WorkDAO(await database.open());
  await works.add(normalizeWorkData(listedBook(new Work({ id: '7', title: 'Tea', author: 'harborbell', updated }), key => key)));
  return works.get('7');
};
afterEach(() => jest.restoreAllMocks());

test('is the one the list has given', async () => {
  expect((await stored(DAY)).updated).toBe(DAY);
});

test('stays unknown where the list has given none: it is not today', async () => {
  expect((await stored(null)).updated).toBeNull();
});
