// "Add to Library" tapped again before the first tap is done, over the real library: the work is in it once, with the
// day of the first tap.
import React from 'react';
import { act, create } from 'react-test-renderer';
import QuickActionsModal from '../../main/components/Library/QuickActionsModal';
import { database } from '../../main/storage/DatabaseManager';
import { LibraryDAO } from '../../main/storage/dao/LibraryDAO';
import { WorkDAO } from '../../main/storage/dao/WorkDAO';
import { phoneDb } from '../helpers/phoneDb';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Platform: { OS: 'android', select: options => options.default },
  Pressable: 'Pressable',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  Dimensions: { get: () => ({ width: 411, height: 914 }) },
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
let mockCategories;
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => JSON.stringify(mockCategories) }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/Popover', () => 'Popover');
jest.mock('../../main/components/WorkScreen/CategorySelectionModal', () => 'CategorySelectionModal');
jest.mock('../../main/web/other/markedLater', () => ({ markForLater: jest.fn() }));
jest.mock('../../main/web/other/bookmarks', () => ({ bookmark: jest.fn() }));
jest.mock('../../main/web/other/bookmarkVisibility', () => ({ askBookmarkVisibility: jest.fn() }));

const WORK = { id: '7', title: 'A Title', author: 'someone', tags: ['Tea'], warnings: [] };
let library;
let works;
let dialog;
let now;
// What the phone is still busy with: the look for the work before it is stored.
let held;
beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  now = 1000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  await database.close();
  mockDb = phoneDb();
  const db = await database.open();
  library = new LibraryDAO(db);
  const real = new WorkDAO(db);
  held = [];
  works = {
    add: work => real.add(work),
    get: id => new Promise(resolve => { held.push(() => resolve(real.get(id))); }),
  };
});
afterEach(() => {
  act(() => dialog.unmount());
  jest.restoreAllMocks();
});

const show = isOpen => (
  <QuickActionsModal isOpen={isOpen} onClose={() => {}} work={WORK} theme={{}} libraryDAO={library} workDAO={works} />
);
const open = async () => {
  await act(async () => dialog.update(show(false)));
  await act(async () => dialog.update(show(true)));
};
const add = async category => {
  const button = dialog.root
    .findAllByType('TouchableOpacity')
    .find(b => b.findAllByProps({ children: 'component_quick_actions_button_library_add' }).length);
  await act(async () => { button.props.onPress(); });
  if (category) await act(async () => { dialog.root.findByType('CategorySelectionModal').props.onSelect(category); });
};
// The phone is done with the first tap, a while later with the second.
const finish = async () => {
  now = 2000;
  await act(async () => held[0]());
  now = 3000;
  await act(async () => held[1]?.());
};
const stored = () => mockDb.raw.prepare('SELECT workId, dateAdded, collection FROM library').all().map(row => ({ ...row }));

test('in a dialog that was opened again meanwhile', async () => {
  mockCategories = ['Default'];
  await act(async () => { dialog = create(show(true)); });
  await add();
  await open();
  await add();
  await finish();
  expect(stored()).toEqual([{ workId: '7', dateAdded: 2000, collection: 'Default' }]);
  // It says so by now.
  await open();
  expect(dialog.root.findAllByProps({ children: 'component_quick_actions_button_library_remove' }).length).toBeGreaterThan(0);
});

test('with two quick taps on one button', async () => {
  mockCategories = ['Default'];
  await act(async () => { dialog = create(show(true)); });
  await add();
  await add();
  await finish();
  expect(stored()).toEqual([{ workId: '7', dateAdded: 2000, collection: 'Default' }]);
});

test('into another category: the work is where the reader put it last', async () => {
  mockCategories = ['Default', 'Winter'];
  await act(async () => { dialog = create(show(true)); });
  await add('Default');
  await open();
  await add('Winter');
  await finish();
  expect(stored()).toEqual([{ workId: '7', dateAdded: 2000, collection: 'Winter' }]);
});
