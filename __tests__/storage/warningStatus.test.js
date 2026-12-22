// Works saved up to 0.1.2 hold "Yes" for any warning tag; reading them puts it right.
import { WorkDAO } from '../../main/storage/dao/WorkDAO';
import { LibraryDAO } from '../../main/storage/dao/LibraryDAO';

const NONE = 'No Archive Warnings Apply';
const OPT_OUT = 'Creator Chose Not To Use Archive Warnings';

const rows = list => [{ rows: { length: list.length, item: i => ({ ...list[i] }) } }];

// One saved work with this status and these warning tags.
function dbWith(warningStatus, warnings) {
  return {
    executeSql: jest.fn(async sql => {
      if (/FROM warnings w/.test(sql)) return rows(warnings.map(name => ({ name })));
      if (/^\s*SELECT t\.name FROM tags/.test(sql)) return rows([]);
      return rows([{ id: 7, title: 'A Title', warningStatus }]);
    }),
  };
}

const readers = [
  ['WorkDAO.get', async db => new WorkDAO(db).get(7)],
  ['WorkDAO.getAll', async db => (await new WorkDAO(db).getAll())[0]],
  ['WorkDAO.getWorksByTag', async db => (await new WorkDAO(db).getWorksByTag('x'))[0]],
  ['LibraryDAO.getByPage', async db => (await new LibraryDAO(db).getByPage())[0].work],
  ['LibraryDAO.search', async db => (await new LibraryDAO(db).search('x'))[0].work],
];

describe.each(readers)('%s', (_, read) => {
  it.each([
    ['Yes', [NONE], 'No'],
    ['Yes', [OPT_OUT], OPT_OUT],
    ['Yes', ['Major Character Death'], 'Yes'],
    ['Yes', ['Major Character Death', OPT_OUT], 'Yes'],
    // Nothing to work it out from: what was saved stands.
    ['Yes', [], 'Yes'],
    ['No', [NONE], 'No'],
    ['NoWarningsApply', [], 'NoWarningsApply'],
  ])('reads a saved %s with %j as %s', async (saved, warnings, status) => {
    const db = dbWith(saved, warnings);
    expect((await read(db)).warningStatus).toBe(status);
    // Reading never writes to the database.
    for (const [sql] of db.executeSql.mock.calls) expect(sql).toMatch(/^\s*SELECT/);
  });
});
