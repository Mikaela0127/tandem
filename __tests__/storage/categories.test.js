// One default category, however the stored data spells it, and no work lost on the way.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadCategories, withDefaultCategory } from '../../main/storage/categories';
import { from8to9 } from '../../main/storage/dbMigration';
import { getJsonSettings } from '../../main/storage/jsonSettings';
import { nodeDb } from '../translation/helpers/nodeDb';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn() }));

afterEach(() => jest.restoreAllMocks());

test.each([
  [[], ['Default']],
  [['default'], ['Default']],
  [['default', 'Winter'], ['Default', 'Winter']],
  [['Winter', 'default'], ['Winter', 'Default']],
  [['Default', 'default', 'Winter'], ['Default', 'Winter']],
  [['Winter'], ['Default', 'Winter']],
  [null, ['Default']],
])('%j is shown as %j', (stored, shown) => {
  expect(withDefaultCategory(stored)).toEqual(shown);
});

test('loads the stored list, or the default category alone', async () => {
  AsyncStorage.getItem.mockResolvedValueOnce(JSON.stringify(['default', 'Winter']));
  expect(await loadCategories()).toEqual(['Default', 'Winter']);
  AsyncStorage.getItem.mockResolvedValueOnce(null);
  expect(await loadCategories()).toEqual(['Default']);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  AsyncStorage.getItem.mockResolvedValueOnce('not JSON');
  expect(await loadCategories()).toEqual(['Default']);
});

test('the category for bookmarks follows, other choices stay', async () => {
  const saved = settings => AsyncStorage.getItem.mockResolvedValueOnce(settings && JSON.stringify(settings));
  saved(null);
  expect((await getJsonSettings()).bookmarksCategory).toBe('Default');
  saved({ time: 720 });
  expect(await getJsonSettings()).toMatchObject({ time: 720, bookmarksCategory: 'Default' });
  saved({ bookmarksCategory: 'default' });
  expect((await getJsonSettings()).bookmarksCategory).toBe('Default');
  saved({ bookmarksCategory: 'Winter' });
  expect((await getJsonSettings()).bookmarksCategory).toBe('Winter');
});

test('the migration joins the two default categories and keeps every work', async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  const db = nodeDb();
  db.raw.exec(`
    CREATE TABLE library (workId TEXT PRIMARY KEY, dateAdded INTEGER, collection TEXT, readIndex INTEGER);
    INSERT INTO library VALUES ('1', 10, 'default', 5), ('2', 20, 'Default', 6), ('3', 30, 'Winter', 7), ('4', 40, 'DEFAULT', 8);
  `);
  await from8to9(db);
  await from8to9(db);
  const rows = db.raw.prepare('SELECT * FROM library ORDER BY workId').all().map(row => Object.values(row));
  expect(rows).toEqual([
    ['1', 10, 'Default', 5],
    ['2', 20, 'Default', 6],
    ['3', 30, 'Winter', 7],
    ['4', 40, 'DEFAULT', 8],
  ]);
});
