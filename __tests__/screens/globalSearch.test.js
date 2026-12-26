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

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn() },
  Platform: { select: options => options.default },
  Dimensions: { get: () => ({ width: 1366 }), addEventListener: () => ({ remove: () => {} }) },
  PixelRatio: { getFontScale: () => 1 },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
let mockBack;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ push: jest.fn() }),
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
  useWideLayout: () => ({ columns: mockColumns }),
}));
jest.mock('../../main/components/common/SmallBookCard', () => 'SmallBookCard');
jest.mock('../../main/screens/translation/tagTranslation', () => ({ TagText: 'TagText', useTagTranslations: () => new Map() }));
jest.mock('../../main/storage/jsonSearches', () => ({ searchJsonPreset: jest.fn(async () => []) }));
jest.mock('../../main/web/ao3Pace', () => ({ RateLimitedError: class extends Error {} }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn() }));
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

const libraryDAO = { search: async () => [] };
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
  AsyncStorage.getItem.mockResolvedValue(JSON.stringify(['default', 'Winter']));
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

test('waits for every source before it says that nothing was found', async () => {
  let answer;
  fetchFilteredWorks.mockReturnValue(new Promise(resolve => { answer = resolve; }));
  await search('');
  expect(texts(tree)).toContain('global_search_start_searching');
  await search('zzz');
  await pass(700);
  expect(waiting(tree)).toBe(true);
  expect(texts(tree)).not.toContain('global_search_no_results');
  await act(async () => answer({ works: [] }));
  await pass(0);
  expect(waiting(tree)).toBe(false);
  expect(texts(tree)).toContain('global_search_no_results');
});

test('also ends the wait when a source fails', async () => {
  fetchFilteredWorks.mockRejectedValue(new Error('offline'));
  await search('zzz');
  await pass(700);
  expect(texts(tree)).toContain('global_search_no_results');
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
  const cards = () => tree.root.findAllByType('SmallBookCard').length;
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
  await search('winter');
  await pass(800);
  const asked = fetchFilteredWorks.mock.calls.length;
  expect(found).toHaveBeenCalledTimes(1);
  await act(async () => { mockBack(); });
  expect(found).toHaveBeenCalledTimes(2);
  expect(fetchFilteredWorks).toHaveBeenCalledTimes(asked);
  found.mockRestore();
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
  found.mockRestore();
});

test('a preset is searched for, and the library opens without the keyboard', async () => {
  fetchFilteredWorks.mockResolvedValue({ works: [] });
  const preset = { wordCount: '>100000' };
  searchJsonPreset.mockResolvedValueOnce([{ name: 'Long ones', preset }]);
  const [open, openSearch] = [jest.fn(), jest.fn()];
  const page = (
    <GlobalSearchScreen
      currentTheme={{}} searchTerm="long" libraryDAO={libraryDAO}
      setActiveScreen={open} openSearch={openSearch} setSelectedCollection={jest.fn()}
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
  expect(Keyboard.dismiss).toHaveBeenCalledTimes(1);
});

test('on a wide iPad the empty part says so, and the found one stays mounted at another width', async () => {
  fetchFilteredWorks.mockResolvedValue({ works: [{ id: '1', title: 'Harry' }] });
  mockColumns = 2;
  await search('harry');
  await pass(700);
  expect(texts(tree).filter(text => text === 'global_search_no_results')).toHaveLength(1);
  const card = tree.root.findByType('SmallBookCard');
  mockColumns = 1;
  await search('harry');
  expect(tree.root.findByType('SmallBookCard')).toBe(card);
  expect(texts(tree)).not.toContain('global_search_no_results');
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

  test('AO3 not answering is said once, not once for each kind', async () => {
    Toast.show.mockClear();
    autoComplete.fetchAutocompleteSuggestions.mockRejectedValueOnce(new Error('offline'));
    await search('winter');
    await pass(3000);
    expect(asked()).toEqual([0, 0, 0, 0]);
    expect(Toast.show).toHaveBeenCalledTimes(1);
  });
});
