// Search across everything: what the page says while it waits, and what counts as a result.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Keyboard } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Toast from 'react-native-toast-message';
import GlobalSearchScreen from '../../main/screens/GlobalSearchScreen';
import { searchJsonPreset } from '../../main/storage/jsonSearches';
import autoComplete from '../../main/web/browse/autoComplete';
import { fetchFilteredWorks } from '../../main/web/browse/fetchWorks';
import { toSearch } from '../../main/utils/searchForm';
import { loginStamp } from '../../main/web/account/login';
import { endSessionGeneration } from '../../main/web/account/staleLogin';
import { RateLimitedError } from '../../main/web/ao3Pace';
import { noticeUnlessShown } from '../../main/web/pauseNotice';
import { useTagTranslations } from '../../main/screens/translation/tagTranslation';

let mockTextScale = 1;
const mockWindow = new Set();
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn() },
  Platform: { select: options => options.default },
  Dimensions: {
    get: () => ({ width: 1366 }),
    addEventListener: (_, listener) => {
      mockWindow.add(listener);
      return { remove: () => mockWindow.delete(listener) };
    },
  },
  PixelRatio: { getFontScale: () => mockTextScale },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
const mockT = (key, options = {}) => [key, ...Object.values(options)].join(' ');
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockT }) }));
let mockTablet = false;
jest.mock('../../main/utils/tablet', () => ({
  ...jest.requireActual('../../main/utils/tablet'),
  get IS_TABLET() { return mockTablet; },
}));
let mockBack;
const mockPush = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ push: mockPush }),
  useFocusEffect: effect => {
    const { useEffect } = require('react');
    useEffect(() => {
      mockBack = effect;
      return effect();
    }, [effect]);
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn() }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
let mockColumns = 1;
jest.mock('../../main/utils/wideLayout', () => ({
  CARD_GAP: 16,
  usePageSides: () => null,
  PAGE_PADDING: 24,
  useWideLayout: () => ({ columns: mockColumns, width: 1000 }),
}));
jest.mock('../../main/components/common/SmallBookCard', () => 'SmallBookCard');
const mockCardDrawn = jest.fn();
jest.mock('../../main/components/Library/BookCard', () => props => {
  mockCardDrawn(props.book.id);
  return require('react').createElement('BookCard', props);
});
jest.mock('../../main/components/Library/CardDialogs', () => ({ CardDialogsHost: 'CardDialogsHost' }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: jest.fn(async () => ({ showStatusBadge: true })) }));
jest.mock('../../main/web/account/login', () => ({ loginStamp: jest.fn(() => 0) }));
jest.mock('../../main/screens/translation/tagTranslation', () => ({
  TagText: ({ tag, translation }) => require('react').createElement('Text', null, translation ?? tag),
  useTagTranslations: jest.fn(() => new Map()),
}));
jest.mock('../../main/storage/jsonSearches', () => ({ searchJsonPreset: jest.fn(async () => []) }));
jest.mock('../../main/web/ao3Pace', () => ({ RateLimitedError: class extends Error {} }));
jest.mock('../../main/web/pauseNotice', () => ({
  noticeUnlessShown: jest.fn(),
  pauseText: retryAt => ({ title: 'pause', body: `until ${retryAt}` }),
}));
jest.mock('../../main/web/browse/fetchWorks', () => ({ fetchFilteredWorks: jest.fn() }));
jest.mock('../../main/web/browse/autoComplete', () => {
  const none = () => jest.fn(async () => []);
  return {
    fetchAutocompleteSuggestions: none(),
    fetchFandomSuggestions: none(),
    fetchRelationshipSuggestions: none(),
    fetchCharacterSuggestions: none(),
    fetchFreeformSuggestions: none(),
  };
});

const libraryDAO = { search: async () => [], getSearchCount: async () => 0 };
const texts = tree => tree.root.findAllByType('Text').map(text => text.props.children);
const waiting = tree => tree.root.findAllByType('ActivityIndicator').length === 1;
let tree;

async function search(searchTerm) {
  const page = <GlobalSearchScreen currentTheme={{}} searchTerm={searchTerm} libraryDAO={libraryDAO} />;
  await act(async () => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}
const pass = ms => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  tree = undefined;
  // Nothing is left of the page of the test before.
  endSessionGeneration();
  AsyncStorage.getItem.mockResolvedValue(JSON.stringify(['default', 'Winter']));
});
afterEach(() => {
  mockColumns = 1;
  act(() => tree.unmount());
  jest.useRealTimers();
});

test('waits for every source before it says that nothing was found', async () => {
  let answer;
  fetchFilteredWorks.mockReturnValue(new Promise(resolve => { answer = resolve; }));
  await search('');
  expect(texts(tree)).toContain('global_search_start_searching');
  await search('zzz');
  // From the first letter on.
  expect(waiting(tree)).toBe(true);
  expect(tree.root.findByType('ActivityIndicator').props.accessibilityLabel).toBe('general_loading');
  await pass(700);
  expect(waiting(tree)).toBe(true);
  expect(texts(tree)).not.toContain('global_search_no_results');
  await act(async () => answer({ works: [] }));
  await pass(0);
  expect(waiting(tree)).toBe(false);
  expect(texts(tree)).toEqual(expect.arrayContaining(['global_search_no_results', 'global_search_nothing_found zzz']));
});

test('also ends the wait when a source fails', async () => {
  fetchFilteredWorks.mockRejectedValue(new Error('offline'));
  await search('zzz');
  await pass(700);
  expect(waiting(tree)).toBe(false);
});

describe('what AO3 did not answer is no "nothing found"', () => {
  const WORKS_FAILED = 'global_search_failed global_search_section_works';
  const pause = Object.assign(new RateLimitedError('pause'), { retryAt: 7 });

  test.each([
    ['works that did not come', () => fetchFilteredWorks.mockRejectedValueOnce(new Error('offline')), [WORKS_FAILED]],
    [
      'a page that is none of AO3',
      () => fetchFilteredWorks.mockRejectedValueOnce(new Error('ao3_page_unknown')),
      [WORKS_FAILED, 'ao3_page_unknown'],
    ],
    ['a pause that AO3 asked for', () => fetchFilteredWorks.mockRejectedValueOnce(pause), ['pause', 'until 7']],
    [
      'tags that did not come',
      () => autoComplete.fetchAutocompleteSuggestions.mockRejectedValueOnce(new Error('offline')),
      ['global_search_failed global_search_section_all_tags'],
    ],
  ])('%s', async (_name, fail, said) => {
    fetchFilteredWorks.mockResolvedValue({ works: [] });
    fail();
    await search('zzz');
    await pass(700);
    expect(texts(tree)).toEqual(expect.arrayContaining(said));
    ['global_search_no_results', 'global_search_nothing_found zzz', 'offline'].forEach(text => expect(texts(tree)).not.toContain(text));
    // An answer to the next words that has nothing in it.
    await search('yyy');
    await pass(700);
    expect(texts(tree)).toContain('global_search_nothing_found yyy');
    expect(texts(tree)).not.toContain(said[0]);
  });

  const inLibrary = () => {
    jest.spyOn(libraryDAO, 'search').mockResolvedValueOnce([{ id: '5' }]);
    jest.spyOn(libraryDAO, 'getSearchCount').mockResolvedValueOnce(1);
  };
  afterEach(() => jest.restoreAllMocks());

  const ONE_ANSWERS = [
    [
      'the works',
      () => {
        fetchFilteredWorks.mockRejectedValueOnce(new Error('offline'));
        autoComplete.fetchAutocompleteSuggestions.mockResolvedValueOnce([{ id: '1', name: 'Snow' }]);
      },
      WORKS_FAILED,
    ],
    [
      'the works, with one from the library',
      () => {
        fetchFilteredWorks.mockRejectedValueOnce(new Error('offline'));
        autoComplete.fetchAutocompleteSuggestions.mockResolvedValueOnce([{ id: '1', name: 'Snow' }]);
        inLibrary();
      },
      WORKS_FAILED,
    ],
    [
      'the tags',
      () => {
        fetchFilteredWorks.mockResolvedValueOnce({ works: [{ id: '1', title: 'Harry' }] });
        autoComplete.fetchAutocompleteSuggestions.mockRejectedValueOnce(new Error('offline'));
      },
      'global_search_failed global_search_section_all_tags',
    ],
  ];
  test.each([['a phone', 1], ['a wide iPad', 2]].flatMap(([device, columns]) =>
    ONE_ANSWERS.map(([name, answer, said]) => [device, name, columns, answer, said]),
  ))('also beside what was found, on %s: %s', async (_device, _name, columns, answer, said) => {
    mockColumns = columns;
    answer();
    await search('zzz');
    await pass(1700);
    expect(texts(tree)).toContain('global_search_end');
    expect(texts(tree).filter(text => /global_search_(failed|no_results)/.test(text))).toEqual([said]);
  });

  test.each([['on a phone nothing', 1, 0], ['on a wide iPad so much in the half that is empty', 2, 1]])(
    'of what AO3 has none of, %s is said',
    async (_name, columns, times) => {
      mockColumns = columns;
      fetchFilteredWorks.mockResolvedValueOnce({ works: [] });
      autoComplete.fetchAutocompleteSuggestions.mockResolvedValueOnce([{ id: '1', name: 'Snow' }]);
      await search('zzz');
      await pass(1700);
      expect(texts(tree)).toContain('global_search_end');
      expect(texts(tree).filter(text => text === 'global_search_no_results')).toHaveLength(times);
    },
  );

  test('a pause that kept both away is told of once, under what the library has', async () => {
    fetchFilteredWorks.mockRejectedValueOnce(pause);
    autoComplete.fetchAutocompleteSuggestions.mockRejectedValueOnce(pause);
    inLibrary();
    await search('zzz');
    await pass(1700);
    expect(texts(tree).filter(text => /^pause|no_results/.test(text))).toEqual(['pause']);
  });
});

test('shows a category when nothing else matches', async () => {
  fetchFilteredWorks.mockResolvedValue({ works: [] });
  await search('wint');
  await pass(700);
  expect(texts(tree)).toContain('global_search_section_categories');
  expect(texts(tree)).not.toContain('global_search_no_results');
});

test('goes back to the start page at once when the field is emptied', async () => {
  fetchFilteredWorks.mockReturnValue(new Promise(() => {}));
  await search('zzz');
  await pass(700);
  await search('');
  expect(texts(tree)).toContain('global_search_start_searching');
  expect(texts(tree)).not.toContain('global_search_no_results');
});

test('a failed source does not keep the results of the term before', async () => {
  const cards = () => tree.root.findAllByType('BookCard').length;
  fetchFilteredWorks.mockResolvedValueOnce({ works: [{ id: '1', title: 'Harry' }] });
  await search('harry');
  await pass(700);
  expect(cards()).toBe(1);
  fetchFilteredWorks.mockRejectedValueOnce(new Error('offline'));
  await search('hermione');
  await pass(700);
  expect(cards()).toBe(0);
});

test('coming back from a work asks the library again, and not AO3', async () => {
  fetchFilteredWorks.mockResolvedValue({ works: [] });
  const found = jest.spyOn(libraryDAO, 'search');
  const count = jest.spyOn(libraryDAO, 'getSearchCount').mockResolvedValue(25);
  await search('winter');
  await pass(800);
  const asked = fetchFilteredWorks.mock.calls.length;
  expect(found.mock.calls).toEqual([['winter', 1, 20]]);
  expect(searchJsonPreset).toHaveBeenLastCalledWith('winter');
  found.mockResolvedValue(numbered(20, id => ({ work: { id }, library: {} })));
  await act(async () => { mockBack(); });
  expect(found).toHaveBeenCalledTimes(2);
  expect(page()).toEqual(expect.arrayContaining(['25', 'row 5', 'global_search_see_all_total 25']));
  expect(fetchFilteredWorks).toHaveBeenCalledTimes(asked);
  // Not for a word that is still being typed.
  await search('winters');
  await act(async () => { mockBack(); });
  expect(found).toHaveBeenCalledTimes(2);
  found.mockRestore();
  count.mockRestore();
});

test('a library search that ends late does not replace a newer one', async () => {
  fetchFilteredWorks.mockResolvedValue({ works: [] });
  const found = jest.spyOn(libraryDAO, 'search').mockResolvedValue([]);
  await search('winter');
  await pass(800);
  let late;
  found.mockReturnValueOnce(new Promise(resolve => { late = resolve; }));
  await act(async () => { mockBack(); });
  await act(async () => { mockBack(); });
  await act(async () => late([{ work: { id: 1 }, library: {} }]));
  expect(tree.root.findAllByType('SmallBookCard')).toHaveLength(0);
  // Nor the one of other words.
  found.mockReturnValueOnce(new Promise(resolve => { late = resolve; }));
  await act(async () => { mockBack(); });
  await search('spring');
  await pass(800);
  await act(async () => late([{ work: { id: 1 }, library: {} }]));
  expect(tree.root.findAllByType('SmallBookCard')).toHaveLength(0);
  found.mockRestore();
});

test('nothing is on show before the search of the words begins, also when the library changes', async () => {
  fetchFilteredWorks.mockResolvedValue({ works: [] });
  const found = jest.spyOn(libraryDAO, 'search').mockResolvedValue([{ work: { id: 1 }, library: {} }]);
  await search('winter');
  await act(async () => { mockBack(); });
  expect(tree.root.findAllByType('SmallBookCard')).toHaveLength(0);
  await pass(700);
  expect(tree.root.findAllByType('SmallBookCard')).toHaveLength(1);
  expect(found).toHaveBeenCalledTimes(1);
  found.mockRestore();
});

test('a preset is searched for, and the library opens without the keyboard', async () => {
  fetchFilteredWorks.mockResolvedValue({ works: [] });
  const preset = { wordCount: '>100000' };
  searchJsonPreset.mockResolvedValueOnce([{ name: 'Long ones', preset }]);
  const [open, openSearch, filter] = [jest.fn(), jest.fn(), jest.fn()];
  const page = (
    <GlobalSearchScreen
      currentTheme={{}} searchTerm="long" libraryDAO={libraryDAO}
      setActiveScreen={open} setLibraryWords={filter} openSearch={openSearch} setSelectedCollection={jest.fn()}
    />
  );
  await act(async () => { tree = create(page); });
  await pass(700);
  Keyboard.dismiss.mockClear();
  const rowWith = text =>
    tree.root.findAllByType('TouchableOpacity').find(row => row.findAllByProps({ children: text }).length);
  act(() => rowWith('Long ones').props.onPress());
  expect(openSearch).toHaveBeenLastCalledWith(preset);
  act(() => rowWith('global_search_search_in_library').props.onPress());
  expect(open).toHaveBeenLastCalledWith('library');
  expect(filter).toHaveBeenLastCalledWith('long');
  expect(Keyboard.dismiss).toHaveBeenCalledTimes(1);
});

test('on a wide iPad the empty part says so, and the found one stays mounted at another width', async () => {
  let answer;
  fetchFilteredWorks.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
  mockColumns = 2;
  await search('wint');
  await pass(700);
  expect(texts(tree)).toContain('Winter');
  expect(texts(tree)).not.toContain('global_search_no_results');
  await act(async () => answer({ works: [{ id: '1', title: 'Harry' }] }));
  await pass(0);
  expect(texts(tree).filter(text => text === 'global_search_no_results')).toHaveLength(1);
  const card = tree.root.findByType('BookCard');
  mockColumns = 1;
  await search('wint');
  expect(tree.root.findByType('BookCard')).toBe(card);
  expect(texts(tree)).not.toContain('global_search_no_results');
});

// What a reader sees from above to below: headings, rows, and `card <id>` for a large one.
const page = () =>
  tree.root
    .findAll(({ type }) => type === 'Text' || type === 'BookCard' || type === 'SmallBookCard')
    .map(({ type, props }) =>
      type === 'BookCard' ? `card ${props.book.id}` : type === 'SmallBookCard' ? `row ${props.work.id}` : [props.children].flat().join(''),
    )
    .filter(text => text !== 'global_search_end');
const press = async name => {
  const button = tree.root
    .findAllByType('TouchableOpacity')
    .find(
      row =>
        row.props.accessibilityLabel === name ||
        row.findAll(({ type, props }) => type === 'Text' && props.children === name).length > 0,
    );
  await act(async () => button.props.onPress());
};
const numbered = (count, make = id => ({ id: String(id) })) => Array.from({ length: count }, (_, i) => make(i + 1));
const tagsNamed = (name, count) => numbered(count, i => ({ id: `${name} ${i}`, name: `${name} ${i}` }));
const settled = (props = {}) => ({ currentTheme: {}, searchTerm: 'tea', libraryDAO, ...props });
const show = async props => {
  await act(async () => {
    tree = create(<GlobalSearchScreen {...settled(props)} />, {
      createNodeMock: ({ type }) => (type === 'ScrollView' ? { scrollTo: mockScroll } : null),
    });
  });
};
const mockScroll = jest.fn();
const scroll = () => tree.root.findByType('ScrollView').props;
const FORM = { anyField: 'tea', sortBy: 'hits' };
const type = async (searchTerm, props) =>
  act(async () => tree.update(<GlobalSearchScreen {...settled({ ...props, searchTerm })} />));

describe('the works', () => {
  const answer = (count, total) => ({ works: numbered(count, id => ({ id: String(id), title: `Work ${id}`, kudos: 0 })), total });
  beforeEach(() => {
    fetchFilteredWorks.mockReset().mockResolvedValue(answer(20, 1234));
    autoComplete.fetchAutocompleteSuggestions.mockReset().mockResolvedValue(tagsNamed('tag', 16));
    autoComplete.fetchFandomSuggestions.mockReset().mockResolvedValue(tagsNamed('fandom', 7));
  });
  afterEach(() => {
    mockColumns = 1;
    autoComplete.fetchAutocompleteSuggestions.mockReset().mockResolvedValue([]);
    autoComplete.fetchFandomSuggestions.mockReset().mockResolvedValue([]);
  });

  const cards = ['card 1', 'card 2', 'card 3', 'card 4', 'card 5'];
  const fandoms = ['global_search_section_fandoms', '7', ...numbered(5, i => `fandom ${i}`), 'global_search_show_all 7'];
  const works = [
    'global_search_section_works', 'global_search_see_all_total 1,234', ...cards, 'global_search_see_all_works_total 1,234',
  ];
  const above = ['global_search_search_in_library', '"tea"'];

  test('are large cards under the first tags, with the way to all of them', async () => {
    await show({ viewMode: 'med' });
    await pass(1700);
    expect(page()).toEqual([
      ...above,
      'global_search_section_all_tags', '16', 'tag 1', 'tag 2', 'tag 3', 'global_search_show_all 16',
      ...works,
      ...fandoms,
    ]);
    const { props } = tree.root.findAllByType('BookCard')[0];
    expect(props).toMatchObject({
      book: { id: '1', title: 'Work 1', likes: 0 },
      viewMode: 'med',
      jsonSettings: { showStatusBadge: true },
      cardWidth: undefined,
    });
  });

  test('are not drawn again by a letter that is typed', async () => {
    const currentTheme = {};
    await show({ currentTheme });
    await pass(1700);
    mockCardDrawn.mockClear();
    await type('teap', { currentTheme });
    expect(mockCardDrawn).not.toHaveBeenCalled();
    await type('teapo', { currentTheme, viewMode: 'med' });
    expect(mockCardDrawn).toHaveBeenCalledTimes(5);
  });

  test('late answers and errors of older words are not seen, and a word on the way is not searched for', async () => {
    const late = [];
    fetchFilteredWorks.mockImplementation(() => new Promise((resolve, reject) => late.push({ resolve, reject })));
    Toast.show.mockClear();
    for (const words of ['t', 'tea', 'teap', 'teapo', 'teapot']) {
      if (tree) await type(words);
      else await show({ searchTerm: words });
      await pass(words === 'teap' ? 300 : 700);
    }
    // One letter finds nothing.
    expect(fetchFilteredWorks.mock.calls.map(([filters]) => filters)).toEqual(
      ['tea', 'teapo', 'teapot'].map(anyField => toSearch({ ...FORM, anyField }).filters),
    );
    await act(async () => late[2].resolve(answer(2, 2)));
    await act(async () => late[1].resolve(answer(4, 4)));
    await act(async () => late[0].reject(new Error('offline')));
    await pass(0);
    expect(page().filter(text => text.startsWith('card'))).toEqual(['card 1', 'card 2']);
    expect(Toast.show).not.toHaveBeenCalled();
  });

  test('a pause that AO3 asked for has its own notice, and another error says what did not come', async () => {
    [Toast.show, noticeUnlessShown].forEach(say => say.mockClear());
    const pause = new RateLimitedError('pause');
    fetchFilteredWorks.mockRejectedValueOnce(pause);
    await show();
    await pass(700);
    expect(noticeUnlessShown.mock.calls).toEqual([[pause]]);
    expect(Toast.show).not.toHaveBeenCalled();
    // Not the words of the HTTP library, which name the whole address.
    fetchFilteredWorks.mockRejectedValueOnce(new Error('Request failed with status code 500: GET https://…'));
    await type('teapot');
    await pass(700);
    expect(Toast.show.mock.calls).toEqual([
      [expect.objectContaining({ type: 'error', text1: 'global_search_failed global_search_section_works', text2: undefined })],
    ]);
  });

  test('every row leads to what it names', async () => {
    const given = Object.fromEntries(
      [
        'currentTheme', 'settingsDAO', 'workDAO', 'setScreens', 'historyDAO', 'progressDAO', 'kudoHistoryDAO',
        'chapterDAO',
      ].map(name => [name, { name }]),
    );
    Object.assign(given, {
      openTagSearch: jest.fn(),
      libraryDAO: { search: async () => [{ work: { id: 7 } }], getSearchCount: async () => 1 },
    });
    const [setActiveScreen, setSelectedCollection, setLibraryWords] = [jest.fn(), jest.fn(), jest.fn()];
    autoComplete.fetchAutocompleteSuggestions.mockResolvedValue([{ id: 'id of the tag', name: 'Winter Tea' }]);
    await show({ ...given, setActiveScreen, setSelectedCollection, setLibraryWords, searchTerm: 'winter' });
    await pass(1700);
    await press('Winter Tea');
    expect(given.openTagSearch.mock.calls).toEqual([['id of the tag']]);
    act(() => tree.root.findByType('SmallBookCard').props.onPress());
    expect(mockPush.mock.lastCall).toEqual(['Work', { workId: 7, ...given }]);
    const { currentTheme, ...rest } = given;
    expect(tree.root.findAllByType('BookCard')[0].props).toMatchObject({ theme: currentTheme, ...rest });
    await press('Winter');
    expect(setSelectedCollection.mock.calls).toEqual([['Winter']]);
    expect(setActiveScreen.mock.calls).toEqual([['library']]);
    // All works of the category, whatever they are called.
    expect(setLibraryWords.mock.calls).toEqual([['']]);
    // These words in all of the library, also when a category was chosen there before.
    await press('global_search_search_in_library');
    expect(setSelectedCollection.mock.lastCall).toEqual([null]);
    expect(setLibraryWords.mock.lastCall).toEqual(['winter']);
  });

  test('the page ends above the bar below, takes taps beside the keyboard, and names its parts', async () => {
    await show();
    await pass(1700);
    expect(scroll().contentContainerStyle[0].paddingBottom).toBe(150);
    expect(scroll()).toMatchObject({ keyboardShouldPersistTaps: 'handled', keyboardDismissMode: undefined });
    const headings = tree.root.findAllByProps({ accessible: true, accessibilityRole: 'header' });
    expect(headings.map(heading => heading.findAllByType('Text')[0].props.children)).toEqual(
      ['all_tags', 'works', 'fandoms'].map(name => `global_search_section_${name}`),
    );
    const { accessibilityLabel } = tree.root
      .findAllByType('TouchableOpacity')
      .find(({ props }) => props.hitSlop).props;
    expect(accessibilityLabel).toBe('global_search_see_all_works_total 1,234');
  });

  test('the tags on show are translated, and no others', async () => {
    useTagTranslations.mockImplementation(names => new Map(names.map(name => [name, `~${name}`])));
    const translated = () => useTagTranslations.mock.calls.findLast(([[name]]) => name === 'tag 1')[0].length;
    await show();
    await pass(1700);
    expect(translated()).toBe(3);
    expect(page()).toEqual(expect.arrayContaining(['~tag 3', '~fandom 5']));
    await press('global_search_show_all 16');
    expect(translated()).toBe(16);
    expect(page()).toContain('~tag 16');
    useTagTranslations.mockImplementation(() => new Map());
  });

  test('on a tablet the cards share their dialogs, and another text size draws the page anew where it was', async () => {
    mockTablet = true;
    const theme = {};
    await show({ currentTheme: theme });
    await pass(1700);
    expect(tree.root.findByType('CardDialogsHost').props.theme).toBe(theme);
    expect(scroll().keyboardDismissMode).toBe('on-drag');
    await press('global_search_show_all 7');
    act(() => scroll().onScroll({ nativeEvent: { contentOffset: { x: 0, y: 840 } } }));
    const [before, list] = [page(), tree.root.findByType('ScrollView')];
    // However old the page is.
    await pass(15 * 60 * 1000);
    fetchFilteredWorks.mockClear();
    mockScroll.mockClear();
    mockTextScale = 1.3;
    await act(async () => mockWindow.forEach(changed => changed()));
    expect(tree.root.findByType('ScrollView')).not.toBe(list);
    expect(page()).toEqual(before);
    expect(scroll().contentOffset).toEqual({ x: 0, y: 840 });
    act(() => scroll().onContentSizeChange(400, 5000));
    expect(mockScroll.mock.calls).toEqual([[{ y: 840, animated: false }]]);
    await pass(1700);
    expect(fetchFilteredWorks).not.toHaveBeenCalled();
    [mockTablet, mockTextScale] = [false, 1];
  });

  test('stand beside the tags where there is room, as wide as their half', async () => {
    mockColumns = 2;
    await show();
    await pass(1700);
    expect(page()).toEqual([
      ...above,
      ...works,
      'global_search_section_all_tags', '16', ...numbered(5, i => `tag ${i}`), 'global_search_show_all 16',
      ...fandoms,
    ]);
    expect(tree.root.findAllByType('BookCard')[0].props.cardWidth).toBe((1000 - 2 * 24 - 16) / 2);
  });

  test('are asked for with the form that opens all of them, and handed over with it', async () => {
    const openSearch = jest.fn();
    await show({ openSearch });
    await pass(700);
    expect(fetchFilteredWorks.mock.calls).toEqual([[toSearch(FORM).filters]]);
    for (const button of ['global_search_see_all_works_total 1,234', 'global_search_see_all_total 1,234']) {
      openSearch.mockClear();
      await press(button);
      const [form, { typed, firstPage }] = openSearch.mock.lastCall;
      expect({ form, typed }).toEqual({ form: FORM, typed: 'tea' });
      expect(firstPage.works).toHaveLength(20);
    }
  });

  test('those of the words before open their own list, also while others are on their way', async () => {
    const openSearch = jest.fn();
    await show({ openSearch });
    await pass(700);
    fetchFilteredWorks.mockReturnValue(new Promise(() => {}));
    await type('coffee', { openSearch });
    await pass(5000);
    await press('global_search_see_all_works_total 1,234');
    expect(openSearch).toHaveBeenLastCalledWith(FORM, { typed: 'tea', firstPage: expect.anything() });
    expect(openSearch.mock.lastCall[1].firstPage.works).toHaveLength(20);
  });

  test('are asked for anew by the list where they are from before a login', async () => {
    const openSearch = jest.fn();
    await show({ openSearch });
    await pass(700);
    loginStamp.mockReturnValue(2);
    await press('global_search_see_all_works_total 1,234');
    expect(openSearch).toHaveBeenLastCalledWith(FORM, { typed: 'tea', firstPage: undefined });
  });

  test('without a number where AO3 gives none', async () => {
    fetchFilteredWorks.mockResolvedValue(answer(20, null));
    await show();
    await pass(700);
    expect(page()).toEqual(expect.arrayContaining(['global_search_see_all', 'global_search_see_all_works']));
  });

  test('no way to all of them where all are on show', async () => {
    fetchFilteredWorks.mockResolvedValue(answer(5, 5));
    await show();
    await pass(700);
    expect(page()).toEqual(expect.arrayContaining(['global_search_section_works', '5', 'card 5']));
    expect(page().join()).not.toContain('see_all');
  });

  test('a section opens in its place, and closes for other words', async () => {
    await show();
    await pass(1700);
    await press('global_search_show_all 16');
    expect(page()).toEqual([
      ...above,
      'global_search_section_all_tags', '16', ...numbered(16, i => `tag ${i}`),
      ...works,
      ...fandoms,
    ]);
    mockScroll.mockClear();
    await type('coffee');
    await pass(1700);
    expect(page()).toContain('global_search_show_all 16');
    // From above again.
    expect(mockScroll.mock.calls).toEqual([[{ y: 0, animated: false }]]);
  });

  test('more works of the library than one page are in the library', async () => {
    const [setActiveScreen, setSelectedCollection, setLibraryWords] = [jest.fn(), jest.fn(), jest.fn()];
    const books = numbered(20, id => ({ work: { id } }));
    const dao = { search: async () => books, getSearchCount: async () => 1035 };
    await show({ libraryDAO: dao, setActiveScreen, setSelectedCollection, setLibraryWords });
    await pass(700);
    expect(page()).toEqual(expect.arrayContaining(['global_search_section_library', '1,035', 'row 5']));
    await press('global_search_see_all_total 1,035');
    expect(setSelectedCollection).toHaveBeenLastCalledWith(null);
    expect(setActiveScreen).toHaveBeenLastCalledWith('library');
    expect(setLibraryWords).toHaveBeenLastCalledWith('tea');
    // All of them are here: the section opens.
    act(() => tree.unmount());
    endSessionGeneration();
    await show({ libraryDAO: { ...dao, search: async () => books.slice(0, 8) } });
    await pass(700);
    await press('global_search_show_all 8');
    expect(page()).toContain('row 8');
  });

  describe('on the way back from a list', () => {
    const leave = () => act(() => tree.unmount());
    const kinds = [
      autoComplete.fetchFandomSuggestions,
      autoComplete.fetchRelationshipSuggestions,
      autoComplete.fetchCharacterSuggestions,
      autoComplete.fetchFreeformSuggestions,
    ];
    const asked = () => [fetchFilteredWorks, ...kinds].map(ask => ask.mock.calls.length);
    beforeEach(() => {
      [fetchFilteredWorks, ...kinds].forEach(ask => ask.mockClear());
      mockScroll.mockClear();
    });

    test('the page is at once as it was, at its place, and AO3 is not asked for the works', async () => {
      await show();
      await pass(1700);
      await press('global_search_show_all 7');
      act(() => scroll().onScroll({ nativeEvent: { contentOffset: { x: 0, y: 840 } } }));
      const before = page();
      leave();
      expect(before).toContain('fandom 7');
      const found = jest.spyOn(libraryDAO, 'search').mockResolvedValue([{ work: { id: 'new' } }]);

      await show();
      expect(page()).toEqual(before);
      expect(waiting(tree)).toBe(false);
      expect(scroll().contentOffset).toEqual({ x: 0, y: 840 });
      // Some cards get their height late.
      act(() => scroll().onContentSizeChange(400, 5000));
      expect(mockScroll).toHaveBeenLastCalledWith({ y: 840, animated: false });
      mockScroll.mockClear();

      // The library is asked again, without the wait of a word that is being typed.
      await pass(0);
      expect(found).toHaveBeenCalledTimes(1);
      expect(page()).toContain('row new');
      expect(asked()[0]).toBe(1);
      act(() => scroll().onScrollBeginDrag());
      act(() => scroll().onContentSizeChange(400, 5100));
      expect(mockScroll).not.toHaveBeenCalled();
      found.mockRestore();
    });

    test('it goes back to its place for two seconds, and not once other words are searched for', async () => {
      await show();
      await pass(1700);
      act(() => scroll().onScroll({ nativeEvent: { contentOffset: { x: 0, y: 840 } } }));
      const scrolled = () => {
        mockScroll.mockClear();
        act(() => scroll().onContentSizeChange(400, 5000));
        return mockScroll.mock.calls.length;
      };
      expect(scrolled()).toBe(0);
      leave();
      await show();
      await pass(1900);
      expect(scrolled()).toBe(1);
      await pass(200);
      expect(scrolled()).toBe(0);
      leave();
      await show();
      await type('coffee');
      await pass(700);
      expect(mockScroll).toHaveBeenLastCalledWith({ y: 0, animated: false });
      expect(scrolled()).toBe(0);
    });

    test('a request that fails now takes nothing away', async () => {
      await show();
      await pass(1700);
      const before = page();
      Toast.show.mockClear();
      leave();
      autoComplete.fetchAutocompleteSuggestions.mockRejectedValueOnce(new Error('offline'));
      await show();
      await pass(10);
      expect(page()).toEqual(before);
      leave();
      autoComplete.fetchFandomSuggestions.mockRejectedValueOnce(new Error('offline'));
      await show();
      await pass(10);
      expect(page()).toEqual(before);
      expect(Toast.show.mock.calls.map(([{ text1 }]) => text1)).toEqual([
        'global_search_failed global_search_section_all_tags',
        'global_search_failed global_search_section_fandoms',
      ]);
    });

    test('what had not come yet is asked for: the kinds of tags, and not the works a second time', async () => {
      let answered;
      fetchFilteredWorks.mockReturnValue(new Promise(resolve => { answered = resolve; }));
      await show();
      await pass(900);
      expect(asked()).toEqual([1, 0, 0, 0, 0]);
      leave();
      await pass(5000);
      expect(asked()).toEqual([1, 0, 0, 0, 0]);
      await show();
      // Without the wait before the kinds of new words.
      await pass(10);
      expect(asked()).toEqual([1, 1, 1, 1, 1]);
      expect(waiting(tree)).toBe(true);
      await act(async () => answered(answer(20, 1234)));
      await pass(0);
      expect(page()).toContain('card 1');
      expect(waiting(tree)).toBe(false);
    });

    test('works that did not come are asked for again, and then kept', async () => {
      fetchFilteredWorks.mockRejectedValueOnce(new Error('offline'));
      await show();
      await pass(1700);
      expect(page()).not.toContain('card 1');
      for (const wasMissing of [true, false]) {
        leave();
        await show();
        expect(waiting(tree)).toBe(wasMissing);
        await pass(10);
        expect(page()).toContain('card 1');
      }
      expect(asked()[0]).toBe(2);
    });

    test('nothing is left of the words before, however early the page went', async () => {
      await show();
      await pass(1700);
      fetchFilteredWorks.mockReturnValue(new Promise(() => {}));
      autoComplete.fetchAutocompleteSuggestions.mockResolvedValue([]);
      await type('coffee');
      await act(async () => jest.advanceTimersByTime(700));
      leave();
      await show({ searchTerm: 'coffee' });
      expect(page()).toEqual(['global_search_search_in_library', '"coffee"']);
      expect(waiting(tree)).toBe(true);
    });

    test.each([
      ['ten minutes', () => pass(10 * 60 * 1000)],
      ['a login', () => loginStamp.mockReturnValue(1)],
      ['a logout', () => endSessionGeneration()],
    ])('after %s AO3 is asked anew', async (_name, wait) => {
      await show();
      await pass(1700);
      leave();
      await wait();
      await show();
      expect(page()).not.toContain('card 1');
      await pass(1700);
      expect(asked()).toEqual([2, 2, 2, 2, 2]);
      expect(page()).toContain('card 1');
    });

    test('other words are another search', async () => {
      await show();
      await pass(1700);
      leave();
      await show({ searchTerm: 'coffee' });
      expect(page()).not.toContain('card 1');
      expect(scroll().contentOffset).toEqual({ x: 0, y: 0 });
      await pass(700);
      expect(asked()[0]).toBe(2);
    });

    test('the same words, typed again after the field was emptied, show the same page', async () => {
      await show();
      await pass(1700);
      const before = page();
      await type('');
      expect(page()).toContain('global_search_start_searching');
      await type(' tea ');
      await pass(0);
      expect(page()).toEqual(before);
      expect(asked()[0]).toBe(1);
    });
  });
});

describe('tag suggestions', () => {
  const kinds = [
    autoComplete.fetchFandomSuggestions,
    autoComplete.fetchRelationshipSuggestions,
    autoComplete.fetchCharacterSuggestions,
    autoComplete.fetchFreeformSuggestions,
  ];
  const asked = () => kinds.map(kind => kind.mock.calls.length);
  const tag = name => ({ id: name, name });
  beforeEach(() => {
    fetchFilteredWorks.mockResolvedValue({ works: [] });
    [autoComplete.fetchAutocompleteSuggestions, ...kinds].forEach(ask => ask.mockReset().mockResolvedValue([]));
  });

  test('each kind is asked for only when the reader stays with the word', async () => {
    autoComplete.fetchAutocompleteSuggestions.mockResolvedValue([tag('Winter')]);
    autoComplete.fetchFandomSuggestions.mockResolvedValueOnce([tag('Winterfell')]);
    await search('wint');
    await pass(700);
    expect(texts(tree)).toContain('global_search_section_all_tags');
    await pass(900);
    await search('winter');
    await pass(700);
    expect(asked()).toEqual([0, 0, 0, 0]);
    await pass(1000);
    expect(asked()).toEqual([1, 1, 1, 1]);
    expect(kinds[0]).toHaveBeenCalledWith('winter');
    expect(texts(tree)).toContain('global_search_section_fandoms');
  });

  test('no tag of any kind: no kind is asked for, and those of the word before go away', async () => {
    autoComplete.fetchAutocompleteSuggestions.mockResolvedValueOnce([tag('Winter')]);
    autoComplete.fetchFandomSuggestions.mockResolvedValueOnce([tag('Winterfell')]);
    await search('winter');
    await pass(1700);
    expect(texts(tree)).toContain('global_search_section_fandoms');
    autoComplete.fetchAutocompleteSuggestions.mockResolvedValueOnce([]);
    await search('winterzzz');
    await pass(1700);
    expect(asked()).toEqual([1, 1, 1, 1]);
    expect(texts(tree)).toContain('global_search_no_results');
  });

  test('those of the word before go away with the first answer', async () => {
    autoComplete.fetchAutocompleteSuggestions.mockResolvedValue([tag('Winter')]);
    autoComplete.fetchFandomSuggestions.mockResolvedValueOnce([tag('Winterfell')]);
    await search('winter');
    await pass(1700);
    await search('spring');
    await pass(700);
    expect(texts(tree)).toContain('global_search_section_all_tags');
    expect(texts(tree)).not.toContain('global_search_section_fandoms');
  });

  test('AO3 not answering is said once, not once for each kind, and those of the word before go away', async () => {
    autoComplete.fetchAutocompleteSuggestions.mockResolvedValueOnce([tag('Winter')]);
    autoComplete.fetchFandomSuggestions.mockResolvedValueOnce([tag('Winterfell')]);
    await search('winter');
    await pass(1700);
    expect(texts(tree)).toContain('Winterfell');
    Toast.show.mockClear();
    autoComplete.fetchAutocompleteSuggestions.mockRejectedValueOnce(new Error('offline'));
    await search('spring');
    await pass(3000);
    expect(asked()).toEqual([1, 1, 1, 1]);
    expect(Toast.show).toHaveBeenCalledTimes(1);
    expect(texts(tree)).not.toContain('Winterfell');
  });
});
