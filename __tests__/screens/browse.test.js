// Browse and its filter form: what they ask AO3 for, for every field of the form, and that the
// list, the line of conditions, the round button and the form always say the same.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert, Keyboard } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import BrowseScreen from '../../main/screens/Browse';
import { fetchFilteredWorks } from '../../main/web/browse/fetchWorks';
import { fetchTagWorks } from '../../main/web/browse/fetchTagsWorks';
import { getJsonSettings } from '../../main/storage/jsonSettings';
import { checkTagCanonical } from '../../main/web/other/tagUtils';
import { forgetSearch, loadDraft, runSearch, runTagSearch } from '../../main/utils/currentSearch';
import { t } from '../helpers/english';
import { OLD_FORMS, SEARCH_FORMS } from '../helpers/searchForms';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockBack;
jest.mock('react-native', () => {
  const nothing = () => ({ remove: () => {} });
  return {
    ActivityIndicator: 'ActivityIndicator',
    Alert: { alert: jest.fn() },
    Animated: {
      timing: (value, { toValue }) => ({
        start: done => {
          value.setValue(toValue);
          done?.({ finished: true });
        },
      }),
      Value: class {
        constructor(at) { this.at = at; }
        get _value() { return this.at; }
        setValue(at) { this.at = at; }
        stopAnimation() {}
      },
      View: 'AnimatedView',
    },
    BackHandler: { addEventListener: (_, listener) => ((mockBack = listener), { remove: () => {} }) },
    DeviceEventEmitter: { addListener: nothing },
    Dimensions: { get: () => ({ width: 390, height: 844 }), addEventListener: nothing },
    Keyboard: { dismiss: jest.fn(), isVisible: () => false },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    PixelRatio: { getFontScale: () => 1 },
    Platform: { OS: 'ios', select: options => options.ios },
    RefreshControl: 'RefreshControl',
    ScrollView: 'ScrollView',
    StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
// Another one for each language, as react-i18next gives it.
let mockT;
jest.mock('react-i18next', () => {
  const { t } = require('../helpers/english');
  return { useTranslation: () => ({ t: mockT ?? t }) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
let mockOnTop = true;
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => mockOnTop }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const kept = new Map();
  return {
    getItem: jest.fn(async key => kept.get(key) ?? null),
    setItem: jest.fn(async (key, value) => { kept.set(key, value); }),
    clear: () => kept.clear(),
  };
});
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('../../main/components/common/AppModal', () => ({ visible, children }) => (visible ? children : null));
jest.mock('../../main/components/common/CustomDropdown', () => {
  const Dropdown = () => null;
  return Object.assign(Dropdown, { Item: () => null });
});
jest.mock('../../main/components/Library/BookCard', () => 'BookCard');
jest.mock('../../main/components/Library/WorkList', () => 'WorkList');
let mockTablet = false;
jest.mock('../../main/utils/tablet', () => ({
  ...jest.requireActual('../../main/utils/tablet'),
  get IS_TABLET() { return mockTablet; },
}));
let mockBeside = 0;
jest.mock('../../main/utils/wideLayout', () => ({ usePageSides: () => null, useWideLayout: () => ({ filterPanel: mockBeside }) }));
jest.mock('../../main/web/other/tagUtils', () => ({ checkTagCanonical: jest.fn() }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: jest.fn(async () => ({})) }));
jest.mock('../../main/web/browse/fetchWorks', () => ({ fetchFilteredWorks: jest.fn() }));
jest.mock('../../main/web/browse/fetchTagsWorks', () => ({ fetchTagWorks: jest.fn() }));

const ROOM = 360;
const page = (name, count = 20) => ({
  works: Array.from({ length: count }, (_, i) => ({ id: `${name} ${i}` })),
  hasMore: count === 20,
});

let tree;
const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await null; });
const wait = ms => act(async () => { jest.advanceTimersByTime(ms); });
const open = async () => {
  await act(async () => {
    tree = create(<BrowseScreen currentTheme={{}} onSearchPanel={() => {}} />, {
      // The room of the line of conditions, and in it 10 points for each letter.
      createNodeMock: ({ props }) => ({
        measure: report => {
          const [text] = [].concat(props.children);
          const letters = text?.props?.numberOfLines === 1 || text?.type === 'Text' ? text.props.children.length : 0;
          report(0, 0, letters ? letters * 10 : ROOM);
        },
        scrollTo: () => {},
      }),
    });
  });
  await settle();
};
const search = async (form, options) => {
  await act(async () => { runSearch(form, options); });
  await settle();
};

const asked = () => [...fetchFilteredWorks.mock.calls, ...fetchTagWorks.mock.calls].length;
const last = () => {
  const [found, tagged] = [fetchFilteredWorks.mock, fetchTagWorks.mock];
  const newest = Math.max(-1, ...tagged.invocationCallOrder) > Math.max(-1, ...found.invocationCallOrder);
  const [tagName, filters, number] = newest ? tagged.lastCall : [null, ...found.lastCall];
  return { tagName, filters: Object.entries(filters), page: number };
};
const shows = text => tree.root.findAllByType('Text').some(({ props }) => props.children === text);
const buttons = () => tree.root.findAllByType('TouchableOpacity');
const button = name =>
  buttons().find(({ props }) => props.accessibilityLabel === name) ??
  buttons().find(it => it.findAllByProps({ children: name }).length);
const press = async name => {
  expect(button(name).props.disabled).not.toBe(true);
  // Not waiting for what it starts: some answers come only later in the test.
  await act(async () => { button(name).props.onPress(); });
  await settle();
};
const field = label => tree.root.findAllByType('TextInput').find(({ props }) => props.accessibilityLabel === label);
const list = () => tree.root.findAllByType('WorkList')[0]?.props;
const works = () => list()?.data.map(({ id }) => id);
const pills = () =>
  buttons()
    .map(({ props }) => props.accessibilityLabel ?? '')
    .filter(label => label.startsWith('Remove condition: '))
    .map(label => label.slice('Remove condition: '.length));

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockBeside = 0;
  mockOnTop = true;
  mockTablet = false;
  mockT = undefined;
  fetchFilteredWorks.mockReset().mockResolvedValue({ works: [] });
  fetchTagWorks.mockReset().mockResolvedValue({ works: [] });
  AsyncStorage.clear();
  forgetSearch();
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
  console.log.mockRestore();
  console.error.mockRestore();
});

const WAYS = {
  // A tag tapped, tags chosen in the sheet of a work, a preset of the search page.
  'a search from elsewhere': form => search(form),
  'the form, filled in': async form => {
    act(() => loadDraft(form));
    await press('Search');
  },
};
describe.each(Object.keys(WAYS))('what AO3 is asked for by %s', way => {
  test.each([...SEARCH_FORMS, ...OLD_FORMS])('%s', async (_name, form, tagName, filters) => {
    runSearch({ title: 'the search before' });
    await open();
    await WAYS[way](form);
    expect(asked()).toBe(2);
    expect(last()).toEqual({ tagName, filters: Object.entries(filters), page: 1 });
  });
});

describe('the list', () => {
  test('loads on with the same search, up to a page that is not full', async () => {
    fetchTagWorks.mockImplementation(async (_tag, _filters, number) => page(number, number === 3 ? 5 : 20));
    runSearch({ canonicalTagName: 'A' });
    await open();
    for (const expected of [2, 3]) {
      await act(async () => list().onEndReached());
      expect(last()).toMatchObject({ tagName: 'A', page: expected });
    }
    await act(async () => list().onEndReached());
    expect(asked()).toBe(3);
    expect(works()).toHaveLength(45);
  });

  // AO3 has the newest works as one page.
  test('of the newest works goes on with a search for all works', async () => {
    fetchFilteredWorks.mockImplementation(async (_filters, number) => page(number));
    await open();
    expect(last()).toEqual({ tagName: null, filters: [], page: 1 });
    await act(async () => list().onEndReached());
    expect(asked()).toBe(2);
    expect(last()).toEqual({
      tagName: null,
      filters: [['work_search[sort_column]', 'revised_at'], ['work_search[sort_direction]', 'desc']],
      page: 2,
    });
    expect(works()).toHaveLength(40);
  });

  test('begins with the page that was handed over, and goes on after it', async () => {
    fetchFilteredWorks.mockResolvedValue(page('second'));
    runSearch({ anyField: 'tea', sortBy: 'hits' }, { firstPage: page('first') });
    await open();
    expect(asked()).toBe(0);
    expect(works()).toHaveLength(20);
    await act(async () => list().onEndReached());
    expect(last()).toMatchObject({ page: 2 });
    expect(works()).toHaveLength(40);
    // Pulled down it is asked for like any other.
    await act(async () => list().refreshControl.props.onRefresh());
    expect(last()).toMatchObject({ page: 1 });
    expect(asked()).toBe(2);
  });

  test('shows the search that started last, whichever answers first', async () => {
    const answers = [];
    fetchFilteredWorks.mockImplementation(() => new Promise(resolve => answers.push(resolve)));
    await open();
    await search({ title: 'A' });
    await search({ title: 'B' });
    await act(async () => answers[2](page('B')));
    await act(async () => answers[1](page('A')));
    await settle();
    expect(works()[0]).toBe('B 0');
  });

  test('of a search is not ended by the last page of the one before, read a moment too late', async () => {
    fetchFilteredWorks.mockResolvedValueOnce(page('A', 5)).mockResolvedValue(page('B'));
    // The settings are read once the works are there.
    let settings;
    getJsonSettings.mockImplementationOnce(() => new Promise(resolve => { settings = resolve; }));
    await open();
    await search({ title: 'B' });
    await act(async () => settings({}));
    await settle();
    expect(works()).toHaveLength(20);
    await act(async () => list().onEndReached());
    expect(last()).toMatchObject({ page: 2 });
  });

  test('stays, and says so, when the next page does not come; the reader asks for it again', async () => {
    runSearch({ title: 'A' });
    fetchFilteredWorks.mockResolvedValueOnce(page('first')).mockRejectedValueOnce(new Error('No answer'));
    await open();
    await act(async () => list().onEndReached());
    const footer = () => {
      let part;
      act(() => { part = create(list().ListFooterComponent()); });
      return part;
    };
    const says = () => JSON.stringify(footer().toJSON());
    expect(works()).toHaveLength(20);
    expect(says()).toContain('"Failed to Load Works"');
    // The words of the network's error are English, whatever the reader reads.
    expect(says()).not.toContain('No answer');
    expect(says()).not.toContain('No more works');
    // Not by itself.
    await act(async () => list().onEndReached());
    expect(asked()).toBe(2);

    fetchFilteredWorks.mockResolvedValue(page('second', 5));
    const { root } = footer();
    await act(async () => root.findByType('TouchableOpacity').props.onPress());
    expect(last()).toMatchObject({ page: 2 });
    expect(works()).toHaveLength(25);
    expect(says()).toContain('No more works');
  });

  // On the Mac the settings lie over the list, which stays as it is under them.
  test('says that the day of a work is not known in the language chosen meanwhile', async () => {
    fetchFilteredWorks.mockResolvedValue({ works: [{ id: '1', updated: null }] });
    await open();
    const says = () => list().renderItem({ item: list().data[0] }).props.book.lastUpdated;
    expect(says()).toBe('Unknown');
    mockT = key => `[fr] ${key}`;
    // With the props it has: a new one would make the cards anew by itself.
    const { props } = tree.root.findByType(BrowseScreen);
    await act(async () => tree.update(<BrowseScreen {...props} />));
    expect(says()).toBe('[fr] general_unknown');
  });

  test('is asked for again after another tab, with the form as it was left', async () => {
    runSearch({ title: 'A' });
    await open();
    await press('Work Info, Title: A');
    await act(async () => field('Creator').props.onChangeText('B'));
    act(() => tree.unmount());
    await open();
    expect(last().filters[0]).toEqual(['work_search[title]', 'A']);
    expect(asked()).toBe(2);
    await press('Work Info, Title: A · Creator: B');
    expect(field('Creator').props.value).toBe('B');
  });
});

test.each([
  ['the first page', () => fetchFilteredWorks.mockRejectedValueOnce(new Error(t('ao3_page_unknown')))],
  ['the next one', () => fetchFilteredWorks.mockResolvedValueOnce(page('first')).mockRejectedValueOnce(new Error(t('ao3_page_unknown')))],
])('what the app itself has to say about %s that fails is shown', async (which, answers) => {
  answers();
  runSearch({ title: 'A' });
  await open();
  if (which === 'the next one') await act(async () => list().onEndReached());
  let footer;
  act(() => {
    footer = which === 'the next one' ? create(list().ListFooterComponent()) : tree;
  });
  expect(JSON.stringify(footer.toJSON())).toContain('This page did not come from AO3.');
});

describe('the conditions under the search box', () => {
  const FORM = { canonicalTagName: 'A | B', completionStatus: 'T', excludedAdditionalTags: ['Angst'] };

  test('are there while the works load, after an error and without a result, and not for the newest works', async () => {
    let answer;
    fetchTagWorks.mockImplementation(() => new Promise((resolve, reject) => { answer = { resolve, reject }; }));
    await open();
    expect(pills()).toEqual([]);
    await search(FORM);
    const all = ['A | B', 'Complete works only', 'Exclude: Angst'];
    expect(shows('Loading works...')).toBe(true);
    expect(pills()).toEqual(all);
    await act(async () => answer.reject(new Error('Network request failed')));
    expect(shows('Failed to Load Works')).toBe(true);
    expect(shows('Network request failed')).toBe(false);
    expect(pills()).toEqual(all);
    await press('Retry');
    await act(async () => answer.resolve({ works: [] }));
    expect(works()).toEqual([]);
    expect(pills()).toEqual(all);
    // They stand beside each of these, which has a key as well.
    expect(console.error.mock.calls.join()).not.toContain('same key');
  });

  test('taken away one after the other: one request, and no further page of the old list before it', async () => {
    fetchTagWorks.mockResolvedValue(page('tag'));
    await open();
    await search(FORM);
    const before = asked();
    await press('Remove condition: Exclude: Angst');
    await wait(500);
    await press('Remove condition: A | B');
    expect(pills()).toEqual(['Complete works only']);
    // The old works stay meanwhile.
    expect(works()).toHaveLength(20);
    await act(async () => list().onEndReached());
    await act(async () => list().refreshControl.props.onRefresh());
    await wait(500);
    expect(asked()).toBe(before);
    await wait(400);
    await settle();
    expect(asked()).toBe(before + 1);
    expect(last()).toMatchObject({ tagName: null, page: 1 });
    expect(last().filters[0]).toEqual(['work_search[complete]', 'T']);
    expect(list().refreshControl.props.refreshing).toBe(false);
  });

  test('have the main tag of a tapped synonym, whose works are asked for at once', async () => {
    checkTagCanonical.mockResolvedValueOnce({ isCanonical: false, canonicalFor: 'A | B' });
    await open();
    const before = asked();
    await act(async () => { await runTagSearch('B'); });
    await settle();
    expect(pills()).toEqual(['A | B']);
    expect(asked()).toBe(before + 1);
    expect(last()).toMatchObject({ tagName: 'A | B', page: 1 });
  });

  test('that do not fit on two lines are counted, and open the form', async () => {
    const tags = Array.from({ length: 9 }, (_, i) => `Tag number ${i}`); // 120 points each
    await open();
    await search({ additionalTags: tags });
    expect(pills()).toEqual(tags.slice(0, 4));
    const more = button('5 more conditions');
    expect(more.findByType('Text').props.children).toBe('+5');
    expect(more.props.disabled).toBe(false);
    const form = () => tree.root.findByType('AnimatedView').props;
    expect(form().accessibilityElementsHidden).toBe(true);
    await act(async () => more.props.onPress());
    expect(form().accessibilityElementsHidden).toBe(false);
  });

  test('the round button clears all of them, after a question', async () => {
    await open();
    expect(button('Clear Filter')).toBeUndefined();
    await search(FORM);
    await press('Clear Filter');
    expect(pills()).toHaveLength(3);
    const [, , answers] = Alert.alert.mock.lastCall;
    await act(async () => answers[1].onPress());
    await settle();
    expect(pills()).toEqual([]);
    expect(last()).toEqual({ tagName: null, filters: [], page: 1 });
    expect(button('Clear Filter')).toBeUndefined();
  });
});

describe('the filter form', () => {
  const SECTIONS = ['Work Info', 'Work Tags', 'Work Tag Exclude', 'Work Stats', 'Search Options'];
  const heads = () =>
    buttons()
      .filter(({ props }) => props.accessibilityValue)
      .map(({ props }) => `${props.accessibilityLabel} (${props.accessibilityValue.text})`);

  test('opens on a phone with all its sections closed, each with what is chosen in it', async () => {
    await open();
    expect(heads()).toEqual([
      'Work Info (Collapsed)',
      'Work Tags (Collapsed)',
      'Work Tag Exclude (Collapsed)',
      'Work Stats (Collapsed)',
      'Search Options, Date Updated, Descending (Collapsed)',
    ]);
    await search({ canonicalTagName: 'A | B', wordCount: '>10', singleChapter: true, rating: '13', kudos: '>5', excludedRatings: ['Mature'], sortBy: 'hits' });
    expect(heads()).toEqual([
      'Work Info, Single Chapter · Word Count: >10 (Collapsed)',
      'Work Tags, Rating: Explicit (Collapsed)',
      'Work Tag Exclude, Mature (Collapsed)',
      'Work Stats, Kudos: >5 (Collapsed)',
      'Search Options, Hits, Descending (Collapsed)',
    ]);
  });

  test('says what is chosen only while a section is closed, and closes them out of sight', async () => {
    await open();
    await search({ title: 'A' });
    await press('Work Search');
    await press('Work Info, Title: A');
    expect(heads()[0]).toBe('Work Info (Expanded)');
    await act(async () => field('Title').props.onChangeText('B'));
    await press('Work Info');
    expect(heads()[0]).toBe('Work Info, Title: B (Collapsed)');
    await press('Work Info, Title: B');
    await press('Close');
    expect(heads()[0]).toBe('Work Info, Title: B (Collapsed)');
    expect(pills()).toEqual(['Title: A']);
  });

  test('has the Back button only while no page lies over the list', async () => {
    const hidden = () => tree.root.findByType('AnimatedView').props.accessibilityElementsHidden;
    const pageOver = async over => {
      mockOnTop = !over;
      await act(async () => tree.update(<BrowseScreen currentTheme={{}} onSearchPanel={() => {}} />));
    };
    await open();
    await press('Work Search');
    // A tapped notification or link opens a work over the open form.
    await pageOver(true);
    expect(mockBack()).toBe(false);
    expect(hidden()).toBe(false);
    await pageOver(false);
    await act(async () => expect(mockBack()).toBe(true));
    expect(hidden()).toBe(true);
  });

  test('makes way for the works of a tag tapped on a page over it, and stays for a search of its own', async () => {
    const hidden = () => tree.root.findByType('AnimatedView').props.accessibilityElementsHidden;
    const page = () => <BrowseScreen currentTheme={{}} onSearchPanel={() => {}} />;
    await open();
    await press('Work Search');
    await search({ title: 'A' });
    expect(hidden()).toBe(false);
    mockOnTop = false;
    await act(async () => tree.update(page()));
    expect(hidden()).toBe(false);
    // The search begins and the page is closed, in one go.
    await act(async () => {
      runSearch({ canonicalTagName: 'Fluff' });
      mockOnTop = true;
      tree.update(page());
    });
    await settle();
    expect(hidden()).toBe(true);
    await press('Work Search');
    await search({ title: 'B' });
    expect(hidden()).toBe(false);
  });

  test('each of its fields is a condition of its own', async () => {
    await open();
    await search({ canonicalTagName: 'A | B' });
    for (const name of ['Work Info', 'Work Tags', 'Work Tag Exclude', 'Work Stats']) await press(name);
    // Into every field its own name.
    for (const { props } of tree.root.findAllByType('TextInput')) {
      await act(async () => props.onChangeText(props.accessibilityLabel));
    }
    const choose = async (name, nth = 0) => {
      const named = buttons().filter(it => it.findAll(({ props }) => props.children === name).length);
      await act(async () => named[nth].props.onPress());
    };
    for (const name of ['Complete works only', 'Exclude crossovers', 'Single Chapter', 'Major Character Death', 'F/M', 'Mature']) {
      await choose(name);
    }
    await choose('Major Character Death', 1);
    const pick = (name, value) =>
      act(async () => {
        tree.root.find(({ props }) => props.onValueChange && props.accessibilityLabel === name).props.onValueChange(value);
      });
    await pick('Rating', '12');
    await pick('Language', 'zh');
    await press('Search Options, Date Updated, Descending');
    await pick('Sort by', 'hits');
    await pick('Sort Direction', 'asc');
    await press('Search');
    expect(last()).toEqual({
      tagName: 'A | B',
      page: 1,
      filters: Object.entries({
        query: 'Any Field',
        title: 'Title',
        creators: 'Creator',
        revised_at: 'Date',
        complete: 'T',
        crossover: 'F',
        single_chapter: '1',
        word_count: 'Word Count',
        language_id: 'zh',
        fandom_names: 'Fandoms',
        rating_ids: '12',
        'archive_warning_ids][': ['18'],
        'category_ids][': ['22'],
        character_names: 'Characters',
        relationship_names: 'Relationships',
        freeform_names: 'Additional Tags',
        excluded_tag_names:
          'Exclude Fandoms,Exclude Characters,Exclude Relationships,Exclude Additional Tags,Mature,Major Character Death',
        hits: 'Hits',
        kudos_count: 'Kudos',
        comments_count: 'Comments',
        bookmarks_count: 'Bookmarks',
        sort_column: 'hits',
        sort_direction: 'asc',
      }).map(([name, value]) => [`work_search[${name}]`, value]),
    });
  });

  test('a tag that is typed and not added yet counts', async () => {
    await open();
    await press('Work Search');
    await press('Work Tags');
    await act(async () => field('Characters').props.onChangeText('Klein'));
    await press('Search');
    expect(last().filters[0]).toEqual(['work_search[character_names]', 'Klein']);
    expect(pills()).toEqual(['Klein']);
    await press('Work Tags, Klein');
    expect(field('Characters').props.value).toBe('');
  });

  test('sends a search once for a double tap, and again for other conditions or a later tap', async () => {
    // Where the form stays on show.
    mockBeside = ROOM;
    await open();
    await search({ title: 'A' });
    await press('Work Tags');
    // Typed and not added yet: the first tap makes a tag of it.
    await act(async () => field('Characters').props.onChangeText('Klein'));
    const before = asked();
    await press('Search');
    await wait(200);
    await press('Search');
    expect(asked()).toBe(before + 1);
    await act(async () => field('Characters').props.onChangeText('Amon'));
    await press('Search');
    expect(asked()).toBe(before + 2);
    expect(last().filters).toContainEqual(['work_search[character_names]', 'Klein,Amon']);
    await wait(1000);
    await press('Search');
    expect(asked()).toBe(before + 3);
  });

  test('clears the search as well as itself', async () => {
    await open();
    await search({ title: 'A' });
    await press('Work Info, Title: A');
    await act(async () => field('Creator').props.onChangeText('B'));
    await press('Clear');
    expect([field('Title').props.value, field('Creator').props.value]).toEqual(['', '']);
    expect(pills()).toEqual([]);
    expect(last()).toEqual({ tagName: null, filters: [], page: 1 });
  });

  test('excludes tags, ratings and warnings without a main tag, too, and with nothing else asked for', async () => {
    await open();
    await press('Work Search');
    await press('Work Tag Exclude');
    await act(async () => field('Exclude Characters').props.onChangeText('Klein'));
    await press('Explicit');
    await press('Creator Chose Not To Use Archive Warnings');
    await press('Search');
    expect(last()).toEqual({
      tagName: null,
      page: 1,
      filters: [
        ['work_search[excluded_tag_names]', 'Klein,Explicit,Choose Not To Use Archive Warnings'],
        ['work_search[sort_column]', 'revised_at'],
        ['work_search[sort_direction]', 'desc'],
      ],
    });
    const excluded = ['Klein', 'Explicit', 'Creator Chose Not To Use Archive Warnings'];
    expect(pills()).toEqual(excluded.map(name => `Exclude: ${name}`));
    expect(heads()).toContain(`Work Tag Exclude, ${excluded.join(' · ')} (Collapsed)`);
    // Without the last of them the newest works are left.
    for (const pill of pills()) await press(`Remove condition: ${pill}`);
    await wait(900);
    await settle();
    expect(last()).toEqual({ tagName: null, filters: [], page: 1 });
    expect(heads()).toContain('Work Tag Exclude (Collapsed)');
  });

  // Android gives the focus of a field that goes away to the search box, which opens the search.
  test('takes no field away that may be in use, unless it lets go of it before', async () => {
    const fields = () => tree.root.findAllByType('TextInput').length;
    await open();
    act(() => loadDraft({ canonicalTagName: 'A | B', excludedAdditionalTags: ['Angst'], excludedRatings: ['Mature'] }));
    await press('Work Tag Exclude, Angst · Mature');
    const excludes = fields();
    await press('Remove canonical tag: A | B');
    await press('Delete Angst');
    await act(async () => field('Exclude Characters').props.onChangeText('half'));
    await press('Mature');
    await act(async () => field('Exclude Characters').props.onChangeText(''));
    expect(heads()).toContain('Work Tag Exclude (Expanded)');
    expect(fields()).toBe(excludes);
    const seen = [];
    Keyboard.dismiss.mockImplementation(() => seen.push(fields()));
    await press('Work Tag Exclude');
    Keyboard.dismiss.mockReset();
    expect(seen).toEqual([excludes]);
    expect(fields()).toBe(0);
    expect(heads()).toContain('Work Tag Exclude (Collapsed)');
  });

  test('a preset is saved with the typed tag, and picked without a search', async () => {
    await open();
    await search({ title: 'A' });
    await press('Work Tags');
    await act(async () => field('Fandoms').props.onChangeText('Tea'));
    await press('Save');
    await act(async () => field('Preset name').props.onChangeText('Mine'));
    await press('Add');
    await press('Clear');
    const before = asked();
    await press('Presets');
    await press('Mine');
    expect(asked()).toBe(before);
    expect(pills()).toEqual([]);
    expect(heads().slice(0, 1)).toEqual(['Work Info, Title: A (Collapsed)']);
    await press('Search');
    expect(last().filters).toEqual([
      ['work_search[title]', 'A'],
      ['work_search[fandom_names]', 'Tea'],
      ['work_search[sort_column]', 'revised_at'],
      ['work_search[sort_direction]', 'desc'],
    ]);
  });

  test('the name of a picked preset goes with what the preset brought', async () => {
    await AsyncStorage.setItem('SearchPresets', JSON.stringify({ presets: [{ name: 'Mine', preset: { title: 'A' } }] }));
    await open();
    const nameToSave = async () => {
      await press('Save');
      const { value } = field('Preset name').props;
      await press('Close');
      return value;
    };
    for (const then of ['Clear', 'Search']) {
      await press('Presets');
      await press('Mine');
      expect(await nameToSave()).toBe('Mine');
      await press(then);
      expect(await nameToSave()).toBe('');
    }
  });

  test('stands beside the works where there is room, and stays open', async () => {
    const panel = () => {
      const { style, accessibilityElementsHidden } = tree.root.findByType('AnimatedView').props;
      const { transform, width } = Object.assign({}, ...style.filter(Boolean).flat());
      return { hidden: accessibilityElementsHidden, below: transform[0].translateY.at, width };
    };
    await open();
    expect(panel()).toEqual({ hidden: true, below: 844, width: undefined });
    act(() => tree.unmount());
    mockBeside = 360;
    await open();
    expect(button('Close')).toBeUndefined();
    await search({ additionalTags: Array.from({ length: 9 }, (_, i) => `Tag number ${i}`) });
    // It is there already, with the conditions that do not fit.
    expect(button('5 more conditions').props.disabled).toBe(true);
    expect(SECTIONS.every(name => heads().some(head => head.startsWith(name)))).toBe(true);
    await press('Search');
    expect(panel()).toEqual({ hidden: false, below: 0, width: 360 });
    expect(list().besideWidth).toBe(360);
  });
});

test('a tablet starts with its last search', async () => {
  mockTablet = true;
  forgetSearch();
  await AsyncStorage.setItem('tempPreset', JSON.stringify({ timestamp: 1, preset: { title: 'A' } }));
  await open();
  expect(last().filters).toContainEqual(['work_search[title]', 'A']);
  act(() => tree.unmount());
  forgetSearch();
  AsyncStorage.clear();
  await open();
  expect(last().filters).toEqual([]);
});
