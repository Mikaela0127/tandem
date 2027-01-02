// The library stays open under other pages: what it shows after a work leaves or enters it.
import React from 'react';
import { act, create } from 'react-test-renderer';
import LibraryScreen from '../../main/screens/Library';
import { LibraryDAO } from '../../main/storage/dao/LibraryDAO';

let mockFocus;
jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    ActivityIndicator: 'ActivityIndicator',
    DeviceEventEmitter: { addListener: () => ({ remove: () => {} }) },
    FlatList: ({ data, renderItem, ListHeaderComponent, ListEmptyComponent, onEndReached }) =>
      createElement(
        'FlatList',
        { onEndReached },
        ListHeaderComponent,
        data.length ? data.map(item => createElement('Row', { key: item.work.id }, renderItem({ item }))) : ListEmptyComponent(),
      ),
    Dimensions: { get: () => ({ width: 390 }), addEventListener: () => ({ remove: () => {} }) },
    Modal: 'Modal',
    PixelRatio: { getFontScale: () => 1 },
    Platform: { OS: 'ios', select: options => options.default },
    RefreshControl: 'RefreshControl',
    ScrollView: 'ScrollView',
    StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    Text: 'Text',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, values) => (key === 'screen_library_subtitle' ? `${values.count} works` : key) }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ push: () => {} }),
  useFocusEffect: effect => {
    const { useEffect } = require('react');
    useEffect(() => {
      let stop = effect();
      mockFocus = {
        leave: () => { stop?.(); stop = undefined; },
        back: () => { stop = effect(); },
      };
      return () => stop?.();
    }, [effect]);
  },
}));
jest.mock('../../main/components/Library/BookCard', () => 'BookCard');
jest.mock('../../main/components/Library/CardDialogs', () => ({ CardDialogsHost: ({ children }) => children }));
jest.mock('../../main/components/common/Popover', () => 'Popover');
jest.mock('../../main/utils/shell', () => ({ useShell: () => ({ kind: 'bar' }) }));
jest.mock('../../main/components/WorkScreen/CategorySelectionModal.jsx', () => 'CategorySelectionModal');
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}) }));
jest.mock('../../main/utils/dates', () => ({ formatAO3Date: () => '' }));

// The library table: `rows` in the order they are shown.
let rows;
let gate;
let countGate;
class FakeLibrary extends LibraryDAO {
  constructor() {
    super({
      executeSql: async (sql, [id, , collection]) => {
        if (sql.startsWith('DELETE')) rows = rows.filter(row => row.id !== id);
        if (sql.startsWith('INSERT')) rows = [{ id, collection }, ...rows];
        return [{ rowsAffected: 1 }];
      },
    });
  }
  chosen(collection) {
    return rows.filter(row => !collection || row.collection === collection);
  }
  async getByPage(page, size, sort, collection) {
    const found = this.chosen(collection).slice((page - 1) * size, page * size);
    await gate?.shift();
    return found.map(row => ({ work: { id: row.id }, library: {} }));
  }
  async getTotalCount(collection) {
    return this.chosen(collection).length;
  }
  async getCollectionsWithCounts() {
    const names = [...new Set(rows.map(row => row.collection))];
    const found = names.map(name => ({ name, count: this.chosen(name).length }));
    await countGate?.shift();
    return found;
  }
}
const workDAO = { get: async id => ({ id, title: `Work ${id}` }) };
const progressDAO = { readingIn: async () => new Map() };

let library;
let tree;
// The chosen category belongs to the app: it outlives the library page, which every tab change closes.
function Page({ closed }) {
  const [chosen, setChosen] = React.useState();
  return closed ? null : (
    <LibraryScreen
      currentTheme={{}}
      libraryDAO={library}
      workDAO={workDAO}
      progressDAO={progressDAO}
      selectedCollection={chosen}
      setSelectedCollection={setChosen}
    />
  );
}
const shown = () => tree.root.findAllByType('BookCard').map(card => card.props.book.id);
const texts = () => tree.root.findAllByType('Text').map(text => [text.props.children].flat().filter(Boolean).join(''));
const settle = (ms = 0) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const works = (count, collection = 'Default') => Array.from({ length: count }, (_, i) => ({ id: i + 1, collection }));

async function open(initial) {
  rows = initial;
  gate = undefined;
  countGate = undefined;
  library = new FakeLibrary();
  await act(async () => { tree = create(<Page />); });
  await settle();
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

test('a work removed on its page is gone when the reader comes back', async () => {
  await open(works(3));
  act(() => mockFocus.leave());
  await act(() => library.remove(2));
  await settle(500);
  expect(shown()).toEqual([1, 2, 3]);

  await act(async () => mockFocus.back());
  await settle();
  expect(shown()).toEqual([1, 3]);
  expect(texts()).toContain('2 works');
});

test('a work removed or added while the library is shown', async () => {
  await open(works(2));
  await act(() => library.remove(1));
  await settle(200);
  expect(shown()).toEqual([2]);
  await act(() => library.add(9, 'Default'));
  await settle(200);
  expect(shown()).toEqual([9, 2]);
});

test('the pages already loaded stay, without an empty list in between', async () => {
  await open(works(50));
  await act(async () => tree.root.findByType('FlatList').props.onEndReached());
  await settle();
  expect(shown()).toHaveLength(40);

  let release;
  gate = [new Promise(resolve => { release = resolve; })];
  await act(() => library.remove(1));
  await settle(200);
  expect(shown()).toHaveLength(40);
  release();
  await settle();
  expect(shown()).toHaveLength(40);
  expect(shown()[0]).toBe(2);

  await act(async () => tree.root.findByType('FlatList').props.onEndReached());
  await settle();
  expect(shown()).toEqual(works(50).map(row => row.id).slice(1));
});

test('a category that lost its last work gives way to the whole library', async () => {
  await open([...works(2), { id: 7, collection: 'Winter' }]);
  const chip = tree.root
    .findAllByType('TouchableOpacity')
    .find(button => button.findAllByType('Text').some(text => text.props.children === 'Winter'));
  await act(async () => chip.props.onPress());
  await settle();
  expect(shown()).toEqual([7]);

  await act(() => library.remove(7));
  await settle(200);
  expect(shown()).toEqual([1, 2]);
});

test('an older load that ends late does not replace a newer one', async () => {
  await open(works(3));
  let release;
  gate = [new Promise(resolve => { release = resolve; })];
  await act(() => library.remove(1));
  await settle(200);
  await act(() => library.remove(2));
  await settle(200);
  expect(shown()).toEqual([3]);
  release();
  await settle();
  expect(shown()).toEqual([3]);
});

test('a chosen category renamed while the library was closed', async () => {
  await open([...works(2), { id: 7, collection: 'Winter' }]);
  const chip = tree.root
    .findAllByType('TouchableOpacity')
    .find(button => button.findAllByType('Text').some(text => text.props.children === 'Winter'));
  await act(async () => chip.props.onPress());
  await settle();

  await act(async () => tree.update(<Page closed />));
  rows = rows.map(row => ({ ...row, collection: row.id === 7 ? 'Snow' : row.collection }));
  await act(async () => tree.update(<Page />));
  await settle();
  expect(shown()).toEqual([1, 2, 7]);
});

test('reaching the end while the list is read again', async () => {
  await open(works(60));
  const end = () => act(async () => tree.root.findByType('FlatList').props.onEndReached());
  await end();
  await settle();
  expect(shown()).toHaveLength(40);

  let release;
  gate = [new Promise(resolve => { release = resolve; })];
  await act(() => library.remove(5));
  await settle(200);
  await end();
  release();
  await settle();
  expect(shown()).toEqual(works(61).map(row => row.id).filter(id => id !== 5 && id <= 60));
  expect(texts()).toContain('59 works');
});

const chip = name =>
  tree.root
    .findAllByType('TouchableOpacity')
    .find(button => button.findAllByType('Text').some(text => text.props.children === name));

test('a category chosen while the categories are read again stays chosen', async () => {
  await open([...works(2), { id: 7, collection: 'Winter' }, { id: 8, collection: 'Snow' }]);
  await act(async () => chip('Winter').props.onPress());
  await settle();

  let release;
  countGate = [new Promise(resolve => { release = resolve; })];
  await act(() => library.remove(7));
  await settle(200);
  await act(async () => chip('Snow').props.onPress());
  await settle();
  release();
  await settle();
  expect(shown()).toEqual([8]);
});

test('categories read earlier do not replace those read later', async () => {
  await open([...works(2), { id: 7, collection: 'Winter' }]);
  await act(async () => chip('Winter').props.onPress());
  await settle();

  let release;
  countGate = [new Promise(resolve => { release = resolve; })];
  await act(() => library.remove(7));
  await settle(200);
  await act(() => library.add(8, 'Winter'));
  await settle(200);
  release();
  await settle();
  expect(chip('Winter')).toBeDefined();
  expect(shown()).toEqual([8]);
});

test('a library that cannot be read says so in the language of the app, with the error under it', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await open(works(2));
  const words = 'database disk image is malformed (code 11 SQLITE_CORRUPT)';
  library.getTotalCount = async () => { throw new Error(words); };
  await act(async () => mockFocus.leave());
  await act(() => library.remove(2));
  await act(async () => mockFocus.back());
  await settle(500);
  console.error.mockRestore();
  expect(texts()).toEqual(['screen_library_loading_failed', 'translation_advice_unknown', words, 'general_retry']);
});
