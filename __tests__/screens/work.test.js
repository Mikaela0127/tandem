// The page of a work: what stands above its chapters, or beside them on a wide window.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import Toast from 'react-native-toast-message';
import ChapterInfoScreen from '../../main/screens/workScreen';
import { useTagTranslations } from '../../main/screens/translation/tagTranslation';
import { useWholeWork } from '../../main/screens/translation/WholeWorkPanel';
import { ProgressDAO } from '../../main/storage/dao/ProgressDAO';
import { database } from '../../main/storage/DatabaseManager';
import { newChapterPlace } from '../../main/utils/newChapterPlace';
import { RateLimitedError } from '../../main/web/ao3Pace';
import { Ao3Refusal } from '../../main/web/other/ao3Answer';
import sendKudo from '../../main/web/other/kudoRequest';
import { KudoHistoryDAO } from '../../main/storage/dao/KudosHistoryDAO';
import { noticeUnlessShown } from '../../main/web/pauseNotice';
import { phoneDb } from '../helpers/phoneDb';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockScrollToOffset = jest.fn();
const mockPush = jest.fn();
// Runs as soon as the list is drawn, before the effects of the page.
let mockDrawn;
const mockHeard = {};
jest.mock('react-native', () => {
  const React = require('react');
  return {
    ActivityIndicator: 'ActivityIndicator',
    Alert: { alert: jest.fn() },
    DeviceEventEmitter: {
      addListener: (name, run) => {
        mockHeard[name] = run;
        return { remove: () => {} };
      },
    },
    // Draws all of its rows in the scroll view it is given.
    FlatList: ({ ref, data, renderItem, keyExtractor, ListHeaderComponent, renderScrollComponent, ...props }) => {
      React.useImperativeHandle(ref, () => ({ scrollToOffset: mockScrollToOffset }));
      React.useLayoutEffect(() => mockDrawn?.());
      return React.cloneElement(renderScrollComponent({ ...props, testID: 'chapters' }), {}, [
        <React.Fragment key="$header">{ListHeaderComponent}</React.Fragment>,
        ...data.map(item => <React.Fragment key={keyExtractor(item)}>{renderItem({ item })}</React.Fragment>),
      ]);
    },
    PixelRatio: { getFontScale: () => 1 },
    Platform: { OS: 'ios', select: options => options.ios ?? options.default },
    Pressable: 'Pressable',
    RefreshControl: 'RefreshControl',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    Text: 'Text',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => {
  const { t } = require('../helpers/english');
  return { useTranslation: () => ({ t }) };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 0 }) }));
// One more each time the page comes back into view.
let mockVisit = 0;
// The pages that lie over each other. As in the app, an action changes the one on top,
// also when the page that sends it is gone.
const mockPage = { name: 'Work' };
let mockPages;
// What the page wants to hear of, such as a swipe that takes it away.
const mockListeners = {};
jest.mock('@react-navigation/native', () => {
  const navigation = {
    addListener: (event, run) => {
      mockListeners[event] = run;
      return () => delete mockListeners[event];
    },
    dispatch: action => action(mockPages),
    isFocused: () => mockPages.at(-1) === mockPage,
    push: (name, params) => {
      mockPush(name, params);
      mockPages.push({ name, params });
    },
  };
  return {
    StackActions: {
      push: (name, params) => pages => pages.push({ name, params }),
      replace: (name, params) => pages => pages.splice(-1, 1, { name, params }),
    },
    useFocusEffect: effect => require('react').useEffect(effect, [effect, mockVisit]),
    useNavigation: () => navigation,
  };
});
let mockFailed;
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async key => (key === 'failedDownloads' ? JSON.stringify(mockFailed) : null),
}));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/FourSquare', () => 'FourSquare');
jest.mock('../../main/components/common/Popover', () => 'Popover');
jest.mock('../../main/components/Library/BookDetailsModal', () => 'BookDetailsModal');
jest.mock('../../main/components/WorkScreen/CategorySelectionModal', () => 'CategorySelectionModal');
jest.mock('../../main/components/WorkScreen/DescriptionComponent', () => ({ WorkDescription: 'WorkDescription' }));
jest.mock('../../main/components/WorkScreen/confirmRemoval', () => ({}));
jest.mock('../../main/components/WorkScreen/useChapterTitle', () => ({ resultsRevision: () => '', useChapterTitle: () => null }));
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: async () => {} }));
const mockQueue = jest.fn(added => added);
const mockForget = jest.fn();
const mockForgetAll = jest.fn();
jest.mock('../../main/downloads/DownloadQueue', () => ({
  addToDownloadQueue: async added => mockQueue([added].flat().map(({ chapterId }) => chapterId)),
  forgetFailedDownloads: async chapterId => mockForget(chapterId),
  forgetDownloads: async chapterId => mockForgetAll(chapterId),
  getDownloadQueue: async () => [],
}));
jest.mock('../../main/downloads/Downloader', () => ({ isDownloaded: async () => false }));
jest.mock('../../main/screens/translation/WholeWorkPanel', () => {
  const state = { reload: jest.fn(), translated: new Set() };
  return { WholeWorkDialog: 'WholeWorkDialog', WholeWorkStrip: 'WholeWorkStrip', useWholeWork: () => state };
});
let mockSummary;
let mockTitle;
let mockLanguage;
jest.mock('../../main/screens/translation/resultTranslation', () => ({
  ResultAttribution: 'ResultAttribution',
  ResultTitle: 'ResultTitle',
  showsResult: (original, translation) => Boolean(translation),
  useResultTranslation: () => ({ madeBy: [], summary: mockSummary, title: mockTitle }),
  workLanguage: () => mockLanguage,
}));
jest.mock('../../main/screens/translation/tagTranslation', () => {
  const translations = new Map();
  return { TagAttribution: 'TagAttribution', TagText: 'TagText', useTagTranslations: jest.fn(() => translations) };
});
// The reader's place comes from real SQLite.
let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../../main/storage/categories', () => ({ DEFAULT_CATEGORY: 'Default', loadCategories: async () => ['Default'] }));
jest.mock('../../main/storage/dao/WorkDAO', () => ({}));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}), updateJsonSettings: () => {} }));
jest.mock('../../main/translation/chapterName', () => ({}));
jest.mock('../../main/translation/configStore', () => ({ loadTranslationSettings: async () => ({}) }));
let mockPrefs;
jest.mock('../../main/translation/readerPrefs', () => ({ loadReaderPrefs: async () => mockPrefs }));
jest.mock('../../main/utils/dialogInsets', () => ({ useDialogInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../main/utils/inAppBrowser', () => ({}));
jest.mock('../../main/utils/saveAs', () => ({}));
jest.mock('../../main/utils/shell', () => ({ useContentWidth: () => 390 }));
let mockDetails = 0;
jest.mock('../../main/utils/wideLayout', () => ({ PAGE_PADDING: 24, useWideLayout: () => ({ workDetails: mockDetails }) }));
jest.mock('../../main/web/download/exportWork', () => ({}));
// AO3's answer to a bookmark or a mark for later.
let mockAnswer;
jest.mock('../../main/web/other/bookmarks', () => ({ bookmark: () => mockAnswer() }));
jest.mock('../../main/web/other/bookmarkVisibility', () => ({ askBookmarkVisibility: async () => 'public' }));
jest.mock('../../main/web/other/kudoRequest', () => jest.fn());
jest.mock('../../main/web/other/markedLater', () => ({ markForLater: () => mockAnswer() }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn() }));
const mockFetchChapter = jest.fn(async () => '<p>Dear M.</p>');
jest.mock('../../main/web/worksScreen/fetchChapter', () => ({ fetchChapterWithTheme: (...given) => mockFetchChapter(...given) }));
let mockWork;
// What AO3 has by now, in place of what is stored.
const mockAsk = jest.fn();
jest.mock('../../main/web/worksScreen/fetchWork', () => ({
  fetchWorkFromWorkID: async (id, _works, _chapters, force, _download, _noWebview, { rethrow } = {}) => {
    if (!force) return mockWork;
    try {
      return await mockAsk(id);
    } catch (error) {
      if (rethrow) throw error;
      return null;
    }
  },
}));

const WORK = {
  id: '900002',
  title: 'Letters from the Fog',
  author: 'nightferry',
  description: 'A letter without a name.',
  tags: Array.from({ length: 40 }, (_, i) => `Tag ${i + 1}`),
  rating: 'Explicit',
  warnings: ['Major Character Death'],
  category: 'M/M',
  words: 610692,
  currentChapter: 3,
  chapterCount: 3,
  kudos: 1968,
  bookmarks: 744,
  hits: 88140,
  updated: Date.UTC(2026, 10, 2),
  language: 'English',
  chapters: [1, 2, 3].map(number => ({ id: number, number, name: `${number}. Part ${number}` })),
};
let tree;
const openTagSearch = jest.fn();
const params = {
  workId: '900002',
  currentTheme: {},
  libraryDAO: { isInLibrary: async () => false },
  progressDAO: new ProgressDAO({ executeSql: (...given) => mockDb.executeSql(...given) }),
  workDAO: { get: async () => WORK },
  openTagSearch,
};
const visit = () =>
  act(async () => {
    tree = create(<ChapterInfoScreen route={{ params }} />);
  });
const draw = () => act(async () => tree.update(<ChapterInfoScreen route={{ params }} />));

const textOf = node => {
  if (typeof node === 'string') return node;
  if (node.type === 'TagText') return node.props.tag;
  if (node.type === 'ResultTitle') return node.props.original;
  if (node.type === 'WorkDescription') return node.props.translation ?? node.props.work.description;
  return node.children.map(textOf).join('');
};
// The texts from the top to the bottom, one for each piece on show.
const PIECES = ['Text', 'TagText', 'ResultTitle', 'WorkDescription'];
const texts = node => {
  if (typeof node === 'string') return [];
  if (PIECES.includes(node.type)) return [textOf(node)];
  return node.children.flatMap(texts);
};
const scrollViews = () => tree.root.findAllByType('ScrollView');
const list = () => scrollViews().find(({ props }) => props.testID === 'chapters');
// The other one with something to pull down; the menus have none.
const beside = () => scrollViews().find(({ props }) => props.refreshControl);
const button = label =>
  tree.root
    .findAllByType('TouchableOpacity')
    .find(node => node.props.accessibilityLabel === label || textOf(node) === label);
const sheet = () => tree.root.findByType('BookDetailsModal').props;
const layout = (view, size) => act(() => view.props.onLayout({ nativeEvent: { layout: size } }));

beforeEach(async () => {
  jest.clearAllMocks();
  mockDetails = 0;
  mockFailed = [];
  mockWork = WORK;
  mockAsk.mockReset().mockImplementation(async () => mockWork);
  mockSummary = undefined;
  mockTitle = undefined;
  mockLanguage = 'en';
  mockPrefs = {};
  mockDrawn = undefined;
  mockPages = [{ name: 'Main' }, mockPage];
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await database.close();
  mockDb = phoneDb();
  await database.open();
  await visit();
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
});

const FACTS = [
  '610,692\u00a0words · 3/3\u00a0chapters · Complete',
  expect.stringMatching(/^English · Updated \S+$/),
  '1,968\u00a0likes · 744\u00a0bookmarks · 88,140\u00a0hits',
];

test('on a phone everything AO3 says of the work stands above its chapters', () => {
  const shown = texts(list());
  const [title, author, facts] = shown;
  expect([title, author]).toEqual(['Letters from the Fog', 'by nightferry']);
  expect(facts.split('\n')).toEqual(FACTS);
  expect(shown.slice(3)).toEqual([
    'Start reading',
    'A letter without a name.',
    ...WORK.tags.slice(0, 6),
    'See all tags (40)',
    'Rating',
    'Explicit',
    'Warnings',
    'Major Character Death',
    'Categories',
    'M/M',
    'Chapters',
    '3 chapters',
    'Newest first',
    '3. Part 3',
    '2. Part 2',
    '1. Part 1',
  ]);
  // A screen reader goes from heading to heading, past all that stands above the chapters.
  const heading = list().findAllByType('Text').find(node => textOf(node) === 'Chapters');
  expect(heading.props.accessibilityRole).toBe('header');
});

test('a translated summary takes the place of the original', async () => {
  mockSummary = 'Une lettre sans nom.';
  await draw();
  expect(texts(list())[4]).toBe('Une lettre sans nom.');
});

test('a page open while the work gets its second chapter goes on with the new id of the first', async () => {
  const chapters = [{ id: 71, number: 1, name: '1. Part 1' }, { id: 72, number: 2, name: '2. Part 2' }];
  params.chapterDAO = { getChaptersForWork: async () => chapters };
  mockWork = { ...WORK, chapters: [{ id: -900002, number: 1, name: '1. Part 1' }] };
  await params.progressDAO.set('900002', -900002, 0.4);
  await params.progressDAO.setLastRead('900002', -900002);
  act(() => tree.unmount());
  await visit();
  expect(button('Continue reading, 40%')).toBeDefined();
  mockDb.raw.exec('UPDATE progress_entries SET chapterID = 71; UPDATE last_read SET chapterID = 71');
  await act(async () => mockHeard.chapters_named({ workId: 5 }));
  expect(button('2. Part 2')).toBeUndefined();
  const marks = useWholeWork().reload;
  marks.mockClear();
  await act(async () => mockHeard.chapters_named({ workId: 900002 }));
  expect(button('2. Part 2')).toBeDefined();
  // Which chapters are translated is read again too: this one had its mark under the old id.
  expect(marks).toHaveBeenCalledTimes(1);
  await act(async () => button('Continue chapter 1, 40%').props.onPress());
  expect(mockPush.mock.lastCall[1].initialChapterData).toMatchObject({ chapterId: 71 });
  mockPages.pop();
  delete params.chapterDAO;
});

test('a chapter opens with its own place, the button to read with that of the next one', async () => {
  const opened = async label => {
    await act(async () => button(label).props.onPress());
    const [page, { initialChapterData }] = mockPush.mock.lastCall;
    mockPages.pop();
    return [page, initialChapterData.chapterId, initialChapterData.chapterIndex];
  };
  expect(await opened('2. Part 2')).toEqual(['Reader', 2, 1]);
  expect(await opened('Start reading')).toEqual(['Reader', 1, 0]);
});

test('a chapter opened before the title of the work is translated hands that title on', async () => {
  mockPrefs = { translateResults: true };
  act(() => tree.unmount());
  await visit();
  await act(async () => button('2. Part 2').props.onPress());
  const { chapterTitles } = mockPush.mock.lastCall[1];
  mockPages.pop();
  // By it the reader sees when AO3's own "Chapter 2" can follow (useCurrentTitles).
  expect(chapterTitles).toMatchObject({ title: 'Letters from the Fog', numbered: false });
});

describe('the button to read', () => {
  // What the reader does with a chapter it opens.
  const read = (chapter, progress) =>
    act(async () => {
      await params.progressDAO.setLastRead('900002', chapter);
      if (progress) await params.progressDAO.set('900002', chapter, progress);
    });
  const visitAgain = async () => {
    act(() => tree.unmount());
    await visit();
  };

  test('leads to the chapter read last, past one left early', async () => {
    await read(1, 0.6);
    await read(2, 0.42);
    expect(button('Continue chapter 2, 42%')).toBeDefined();
    await visitAgain();
    expect(button('Continue chapter 2, 42%')).toBeDefined();
  });

  test('leads to the one after it, once it is read to its end', async () => {
    await read(1, 0.6);
    await read(2, 1);
    expect(button('Continue chapter 3')).toBeDefined();
    await visitAgain();
    expect(button('Continue chapter 3')).toBeDefined();
  });

  test('stays there when the chapter just left is saved a moment later, or another work is read', async () => {
    await read(1, 0.5);
    await read(3);
    await act(() => params.progressDAO.set('900002', 1, 0.55));
    await act(() => params.progressDAO.setLastRead('900003', 1));
    expect(button('Continue chapter 3')).toBeDefined();
  });

  test('changes when the page is back, not under the reader that covers it', async () => {
    mockPages.push({ name: 'Reader' });
    await read(1, 0.5);
    await read(2, 0.4);
    expect(button('Start reading')).toBeDefined();
    mockPages.pop();
    mockVisit += 1;
    await draw();
    expect(button('Continue chapter 2, 40%')).toBeDefined();
  });

  test('leads to the one before, when the author has taken the last one away', async () => {
    await read(2, 0.3);
    await read(3);
    mockWork = { ...WORK, chapters: WORK.chapters.slice(0, 2) };
    await act(async () => list().props.refreshControl.props.onRefresh());
    expect(button('Continue chapter 2, 30%')).toBeDefined();
  });

  test('opens a chapter at its start to read it again, a row and "Continue" at its place', async () => {
    const opened = async label => {
      await act(async () => button(label).props.onPress());
      mockPages.pop();
      const { chapterId, fromStart } = mockPush.mock.lastCall[1].initialChapterData;
      return [chapterId, fromStart];
    };
    await read(3, 1);
    expect(await opened('Reread last chapter')).toEqual([3, true]);
    // Left at once: nothing of it was saved.
    await read(3);
    expect(button('Reread last chapter')).toBeDefined();
    expect(await opened('3. Part 3, Read')).toEqual([3, false]);
    await read(2, 0.4);
    expect(await opened('Continue chapter 2, 40%')).toEqual([2, false]);
    await read(1, 1);
    mockWork = { ...WORK, chapters: WORK.chapters.slice(0, 1) };
    await act(async () => list().props.refreshControl.props.onRefresh());
    expect(await opened('Read again')).toEqual([1, true]);
  });

  test('names the next chapter to download; the unread ones are all there are', async () => {
    await read(1, 1);
    await read(3, 0.4);
    await act(async () => button('Download, Next chapter').props.onPress());
    expect(mockQueue).toHaveBeenLastCalledWith([3]);
    await act(async () => button('Download, Unread').props.onPress());
    expect(mockQueue).toHaveBeenLastCalledWith([2, 3]);
  });
});

// If the app ends in between, or the phone is too full to write it down, the chapter is not lost.
test('a chapter that failed is off that list only when it waits on the other one', async () => {
  act(() => tree.unmount());
  mockFailed = [{ workId: '900002', chapterId: 2 }];
  await visit();
  mockQueue.mockReturnValueOnce(undefined);
  await act(async () => button('Download failed, try again').props.onPress());
  expect(mockForget).not.toHaveBeenCalled();
  await act(async () => button('Download failed, try again').props.onPress());
  expect(mockQueue.mock.calls).toEqual([[[2]], [[2]]]);
  expect(mockForget.mock.calls).toEqual([[2]]);
  expect(mockForget.mock.invocationCallOrder[0]).toBeGreaterThan(mockQueue.mock.invocationCallOrder[1]);
});

test.each([
  ['the profile of the author', 'nightferry', ['User', 'nightferry']],
  ['nothing where the work is anonymous: AO3 has no profile of that name', 'Anonymous', undefined],
])('a tap on the author opens %s', async (_name, author, opened) => {
  mockWork = { ...WORK, author };
  await act(async () => beside().props.refreshControl.props.onRefresh());
  expect(texts(tree.root)).toContain(`by ${author}`);
  await act(async () => button(`by ${author}`)?.props.onPress());
  expect(mockPush.mock.calls.map(([page, { username }]) => [page, username])).toEqual(opened ? [opened] : []);
});

test('"Delete all" asks first, and also takes back the ones that failed and would come with the next start', async () => {
  const menu = () => tree.root.findAllByType('Modal').find(node => node.findAllByProps({ children: 'Delete all' }).length).props;
  await act(async () => button('Download').props.onPress());
  expect(menu().visible).toBe(true);
  await act(async () => button('Delete all').props.onPress());
  expect(mockForgetAll).not.toHaveBeenCalled();
  // iOS drops a question that comes while a menu closes.
  expect(menu().visible).toBe(true);
  const [[title, question, [cancel, confirm]]] = Alert.alert.mock.calls;
  expect([title, question]).toEqual(['Delete all', 'Every downloaded chapter of this work is removed from this device. Your reading progress stays.']);
  expect(cancel).toEqual({ text: 'Cancel', style: 'cancel' });
  await act(async () => confirm.onPress());
  expect(menu().visible).toBe(false);
  expect(mockForgetAll.mock.calls).toEqual([[1], [2], [3]]);
});

describe('"Add to library" that is tapped before the library has answered', () => {
  const stored = jest.requireMock('../../main/storage/categories');
  const { libraryDAO } = params;
  let look;
  let names;
  const visitWith = async given => {
    act(() => tree.unmount());
    names = given;
    stored.loadCategories = async () => names;
    params.libraryDAO = {
      isInLibrary: () => new Promise((resolve, reject) => { look = { resolve, reject }; }),
      add: jest.fn(async () => {}),
    };
    await visit();
  };
  const tap = () => act(async () => { button('Add to Library').props.onPress(); });
  const added = () => params.libraryDAO.add.mock.calls;
  const chooser = () => tree.root.findByType('CategorySelectionModal').props;
  afterEach(() => {
    params.libraryDAO = libraryDAO;
    stored.loadCategories = async () => ['Default'];
  });

  test('leaves a work alone that turns out to be there', async () => {
    await visitWith(['Default']);
    await tap();
    await act(async () => look.resolve(true));
    expect(added()).toEqual([]);
    expect(Toast.show).not.toHaveBeenCalled();
    expect(button('In Library').props.accessibilityState.selected).toBe(true);
  });

  test('is done as soon as it says that the work is not there', async () => {
    await visitWith(['Default']);
    await tap();
    expect(added()).toEqual([]);
    await act(async () => look.resolve(false));
    expect(added()).toEqual([['900002', 'Default']]);
    expect(Toast.show).toHaveBeenCalledTimes(1);
    expect(button('In Library')).toBeDefined();
  });

  test('is tried all the same when the library cannot be read', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await visitWith(['Default']);
    await tap();
    await act(async () => look.reject(new Error('database is locked (code 5)')));
    expect(added()).toEqual([['900002', 'Default']]);
  });

  test('is done also when the reader has gone back by then', async () => {
    await visitWith(['Default']);
    await tap();
    mockPages.pop();
    act(() => tree.unmount());
    await act(async () => look.resolve(false));
    expect(added()).toEqual([['900002', 'Default']]);
    await visit();
  });

  test('asks for the category, also for one that was made since the page was opened', async () => {
    await visitWith(['Default']);
    names = ['Default', 'Winter'];
    await tap();
    expect(chooser().visible).toBe(false);
    await act(async () => look.resolve(false));
    expect(added()).toEqual([]);
    expect(chooser()).toMatchObject({ visible: true, categories: ['Default', 'Winter'] });
    await act(async () => chooser().onSelect('Winter'));
    expect(added()).toEqual([['900002', 'Winter']]);
  });

  test('does not ask over another page', async () => {
    await visitWith(['Default', 'Winter']);
    await tap();
    mockPages.push({ name: 'Reader' });
    await act(async () => look.resolve(false));
    expect(chooser().visible).toBe(false);
    expect(added()).toEqual([]);
  });
});

describe('the heart', () => {
  const heart = () => tree.root.findAllByType('TouchableOpacity').find(({ props }) => /^(Like|Liked|Sending\.\.\.)$/.test(props.accessibilityLabel));
  const look = () => {
    const { accessibilityLabel, accessibilityState } = heart().props;
    return [accessibilityLabel, accessibilityState.selected, accessibilityState.busy, heart().props.disabled, heart().findAllByType('Icon').map(({ props }) => props.name)];
  };
  const kudos = new KudoHistoryDAO({ executeSql: (...given) => mockDb.executeSql(...given) });

  test('sends kudos, says so at the foot of the page and keeps them in the history', async () => {
    params.kudoHistoryDAO = kudos;
    await draw();
    delete params.kudoHistoryDAO;
    let arrive;
    sendKudo.mockReturnValueOnce(new Promise(resolve => { arrive = resolve; }));
    expect(look()).toEqual(['Like', false, false, false, ['favorite-border']]);
    act(() => { heart().props.onPress(); });
    expect(look()).toEqual(['Sending...', false, true, true, []]);
    await act(async () => arrive('sent'));
    expect(look()).toEqual(['Liked', true, false, false, ['favorite']]);
    expect(sendKudo.mock.calls).toEqual([['900002']]);
    expect(Toast.show.mock.calls).toEqual([
      [{ type: 'success', text1: 'Success', text2: 'Kudo sent successfully!', position: 'bottom', bottomOffset: 80 }],
    ]);
    expect((await kudos.getAll()).map(({ workId }) => workId)).toEqual(['900002']);
  });

  test('is full from the start where the history has kudos, and a tap sends nothing', async () => {
    await kudos.add({ workId: '900002', date: 1 });
    params.kudoHistoryDAO = kudos;
    await draw();
    delete params.kudoHistoryDAO;
    expect(look()).toEqual(['Liked', true, false, false, ['favorite']]);
    await act(async () => heart().props.onPress());
    expect(sendKudo).not.toHaveBeenCalled();
    expect(Toast.show.mock.calls.map(([{ type }]) => type)).toEqual(['info']);
  });

  test('stays empty where that fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    for (const answer of [async () => false, async () => { throw new Error('offline'); }]) {
      Toast.show.mockClear();
      sendKudo.mockImplementationOnce(answer);
      await act(async () => heart().props.onPress());
      expect(look()).toEqual(['Like', false, false, false, ['favorite-border']]);
      expect(Toast.show.mock.calls).toEqual([
        [{ type: 'error', text1: 'Error', text2: 'Failed to send kudo. Please try again.', position: 'bottom', bottomOffset: 80 }],
      ]);
    }
  });
});

describe.each([
  ['Bookmark', 'Failed to Bookmark'],
  ['Mark for later', 'Failed to Mark for Later'],
])('"%s" in the menu', (entry, failed) => {
  const choose = () => act(async () => button(entry).props.onPress());

  test('says what has failed', async () => {
    mockAnswer = async () => { throw new Error('Authenticity token tag not found'); };
    await choose();
    expect(Toast.show.mock.calls.map(([{ type, text1, text2 }]) => [type, text1, text2])).toEqual([['error', 'Error', failed]]);
  });

  test('says why AO3 refuses, where it does', async () => {
    mockAnswer = async () => { throw new Ao3Refusal('Your account has been suspended.'); };
    await choose();
    expect(Toast.show.mock.calls.map(([{ type, text1, text2 }]) => [type, text1, text2])).toEqual([
      ['error', 'Error', 'Your account has been suspended.'],
    ]);
  });

  test('leaves the notice of a pause of AO3 alone, which says when to try again', async () => {
    mockAnswer = async () => { throw new RateLimitedError(1); };
    await choose();
    expect(Toast.show).not.toHaveBeenCalled();
  });
});

// A chapter opened from the history, an update or a link lies on this page before the page is
// drawn: a StatusBar here would come after the reader's, and win.
test('the status bar is left to the app, and to the reader on top', () => {
  expect(tree.root.findAllByType('StatusBar').length).toBe(0);
});

test('nothing of it hides behind a button any more', () => {
  expect(button('Add to Library')).toBeDefined();
  expect(button('More Info')).toBeUndefined();
});

test('all tags open in their sheet, and a tap on one searches for it', () => {
  expect(sheet()).toMatchObject({ isOpen: false, mode: 'allTags' });
  act(() => button('See all tags (40)').props.onPress());
  expect(sheet()).toMatchObject({ isOpen: true, mode: 'allTags' });
  expect(sheet().book).toMatchObject({ id: '900002', title: 'Letters from the Fog', tags: WORK.tags });
  act(() => sheet().openTagSearch('Tag 9'));
  act(() => sheet().onClose());
  expect(sheet().isOpen).toBe(false);
  act(() => button('Tag 2').props.onPress());
  expect(openTagSearch.mock.calls).toEqual([['Tag 9'], ['Tag 2']]);
});

test('on a wide window it stands beside them, with the numbers in its table', async () => {
  mockDetails = 400;
  await draw();
  const shown = texts(beside());
  expect(shown).toContain('88,140');
  expect(shown).toContain('See all tags (40)');
  expect(shown.join('\n')).not.toContain('Updated ');
  expect(texts(list())).toEqual(['3. Part 3', '2. Part 2', '1. Part 1']);
  expect(list().props.maintainVisibleContentPosition).toBeUndefined();
  expect(tree.root.findAllByProps({ children: 'Chapters' })).not.toHaveLength(0);
});

test('its tags are translated once, wherever they stand', async () => {
  const asked = () => useTagTranslations.mock.lastCall[0];
  expect(asked()).toEqual(WORK.tags.slice(0, 6));
  mockDetails = 400;
  await draw();
  expect(asked()).toEqual(WORK.tags.slice(0, 12));
  // The page asks, not the part that is drawn anew when it moves.
  expect(useTagTranslations.mock.results.length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({ translations: useTagTranslations.mock.results.at(-1).value })).not.toHaveLength(0);
});

describe('what takes long to load', () => {
  const pages = () => mockPages.map(({ name }) => name);
  const chapter = () => mockPages.at(-1).params.initialChapterData.chapterIndex;
  const openWith = given =>
    act(async () => {
      tree.unmount();
      tree = create(<ChapterInfoScreen route={{ params: { ...params, ...given } }} />);
    });
  const openAt = loadChapter => openWith({ loadChapter });
  // Not to be waited for: that would take until the chapter is there.
  const press = label =>
    act(async () => {
      button(label).props.onPress();
    });
  const leave = () =>
    act(() => {
      mockPages.pop();
      tree.unmount();
    });
  // The next chapter asked for comes only when the function returned is called.
  const slow = () => {
    let arrive;
    mockFetchChapter.mockReturnValueOnce(new Promise(resolve => (arrive = resolve)));
    return () => act(async () => arrive('<p>Dear M.</p>'));
  };
  // iOS tells of a swipe as it begins. The page is on top until the swipe has taken it away.
  const swipe = () => act(() => mockListeners.transitionStart?.({ data: { closing: true } }));

  describe.each([
    ['a work opened at a chapter, as from the history', () => openAt(1)],
    ['a chapter tapped', () => press('2. Part 2')],
  ])('%s', (_, start) => {
    test('tells of the pause that AO3 wants, and of nothing else', async () => {
      const pause = new RateLimitedError(1);
      mockFetchChapter.mockRejectedValueOnce(pause);
      await start();
      expect(noticeUnlessShown.mock.calls).toEqual([[pause]]);
      expect(Toast.show).not.toHaveBeenCalled();
    });

    test('shows the chapter over the page of the work', async () => {
      const arrive = slow();
      await start();
      expect(pages()).toEqual(['Main', 'Work']);
      await arrive();
      expect(pages()).toEqual(['Main', 'Work', 'Reader']);
      expect(chapter()).toBe(1);
    });

    test('opens nothing for whoever has gone back', async () => {
      const arrive = slow();
      await start();
      leave();
      await arrive();
      expect(pages()).toEqual(['Main']);
    });

    test('leaves a page alone that was opened meanwhile, with the work under it', async () => {
      const arrive = slow();
      await start();
      mockPages.push({ name: 'User' });
      await arrive();
      expect(pages()).toEqual(['Main', 'Work', 'User']);
      expect(mockPages[1]).toBe(mockPage);
      expect(button('Start reading')).toBeDefined();
    });

    test('opens nothing while the page is swiped away, nor once it is gone', async () => {
      const arrive = slow();
      await start();
      swipe();
      await arrive();
      expect(pages()).toEqual(['Main', 'Work']);
      leave();
      await act(async () => {});
      expect(pages()).toEqual(['Main']);
    });

    test('opens the chapter after all when the swipe is given up', async () => {
      const arrive = slow();
      await start();
      swipe();
      await arrive();
      await act(async () => mockListeners.gestureCancel?.());
      expect(pages()).toEqual(['Main', 'Work', 'Reader']);
    });
  });

  const said = () => Toast.show.mock.calls.map(([{ text2 }]) => text2);

  test('says in the words of the app that the chapter did not come, not in those of the library, over the stored work', async () => {
    mockFetchChapter.mockRejectedValueOnce(new Error('Request failed with status code 503: GET https://archiveofourown.org/works/7'));
    await openAt(1);
    expect(said()).toEqual(['Failed to load chapter']);
    expect(texts(tree.root)).toContain('Letters from the Fog');
    expect(button('Start reading')).toBeDefined();
    mockFetchChapter.mockResolvedValueOnce(null);
    await openAt(1);
    expect(said()).toHaveLength(2);
  });

  describe('a link to a chapter', () => {
    const chapters = [...WORK.chapters, { id: 4, number: 4, name: '4. Part 4' }];
    const openLink = id => openWith({ url: `https://archiveofourown.org/works/900002/chapters/${id}` });

    test('that is stored asks AO3 for nothing else', async () => {
      await openLink(3);
      expect(chapter()).toBe(2);
      expect(mockAsk).not.toHaveBeenCalled();
    });

    // AO3 itself leads from the address of a work to that of its first chapter.
    test('that is the first one leads to the page of the work', async () => {
      await openLink(1);
      expect(pages()).toEqual(['Main', 'Work']);
      expect(mockFetchChapter).not.toHaveBeenCalled();
    });

    test('opens that one, too, where it is told of as new', async () => {
      await openWith(newChapterPlace({ workId: '900002', chapterID: 1, chapterNumber: 1 }));
      expect(pages()).toEqual(['Main', 'Work', 'Reader']);
      expect(chapter()).toBe(0);
      expect(mockPages.at(-1).params.initialChapterData).toMatchObject({ chapterId: 1, hasPreviousChapter: false, hasNextChapter: true });
    });

    test('of a work that has only just come asks no second time', async () => {
      jest.spyOn(params.workDAO, 'get').mockResolvedValue(null);
      await openLink(9);
      expect(mockAsk).not.toHaveBeenCalled();
      expect(said()).toEqual(['Failed to load chapter']);
    });

    test('posted since the work was stored opens that chapter', async () => {
      mockAsk.mockResolvedValueOnce({ ...WORK, chapters });
      await openLink(4);
      expect(pages()).toEqual(['Main', 'Work', 'Reader']);
      expect(chapter()).toBe(3);
      expect(mockPages.at(-1).params.chapterList).toHaveLength(4);
    });

    test.each([
      ['which AO3 does not list', () => WORK, 'Failed to load chapter'],
      ['while there is no network', () => { throw new Error('Network Error'); }, 'Failed to load chapter'],
      // It has an id of its own, and stands on the page of the work.
      ['the only one', () => ({ ...WORK, chapters: [{ id: 'w900002', number: 1, name: 'Only' }] }), undefined],
    ])('%s, leads to the page of the work', async (_name, answer, words) => {
      mockAsk.mockImplementationOnce(async () => answer());
      await openLink(9);
      expect(pages()).toEqual(['Main', 'Work']);
      expect(said()).toEqual(words ? [words] : []);
      expect(texts(tree.root)).toContain('Letters from the Fog');
      expect(mockAsk).toHaveBeenCalledTimes(1);
    });

    test('tells of the pause that AO3 wants, where it had to ask for the chapter', async () => {
      const pause = new RateLimitedError(1);
      mockAsk.mockRejectedValueOnce(pause);
      await openLink(9);
      expect(noticeUnlessShown.mock.calls).toEqual([[pause]]);
      expect(said()).toEqual([]);
    });

    test.each([
      ['without network', async () => { throw new Error('Network Error'); }],
      ['while AO3 shows another page', async () => null],
    ])('of a stored work of one chapter leads to its page without a complaint, also %s', async (_name, answer) => {
      mockWork = { ...WORK, chapters: [{ id: -900002, number: 1, name: 'Only' }] };
      mockAsk.mockImplementationOnce(answer);
      await openLink(9);
      expect(pages()).toEqual(['Main', 'Work']);
      expect(said()).toEqual([]);
      expect(texts(tree.root)).toContain('Letters from the Fog');
      expect(button('Start reading')).toBeDefined();
    });
  });

  test.each([
    ['who has gone back', leave],
    ['who has opened another page', () => mockPages.push({ name: 'User' })],
  ])('a chapter that does not come is no news for the reader %s', async (_name, go) => {
    let fail;
    mockFetchChapter.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await openAt(1);
    go();
    await act(async () => fail(new Error('Network Error')));
    expect(said()).toEqual([]);
  });

  test('the reader is told how to translate the titles, as from the page of the work', async () => {
    const { currentTitles } = jest.requireActual('../../main/components/WorkScreen/useChapterTitle');
    const titles = () => mockPages.at(-1).params.chapterTitles;
    await openAt(1);
    expect(currentTitles(titles(), { on: true, revision: 'zh|a' })).toEqual({
      title: 'Letters from the Fog', language: 'English', asked: 0, revision: 'zh|a', numbered: false,
    });
    // Not without the setting.
    expect(currentTitles(titles(), { on: false, revision: 'zh|a' })).toBeNull();
    mockPages = [{ name: 'Main' }, mockPage];
    // AO3's own "Chapter 2" goes with the title of the work.
    mockTitle = '雾中来信';
    await openAt(1);
    expect(titles().numbered).toBe(true);
    mockPages = [{ name: 'Main' }, mockPage];
    mockLanguage = 'zh';
    await openAt(1);
    expect(titles()).toBeNull();
  });

  test('a work that was left asks for no chapter', async () => {
    let arrive;
    mockWork = new Promise(resolve => (arrive = resolve));
    await openAt(1);
    leave();
    await act(async () => arrive(WORK));
    expect(pages()).toEqual(['Main']);
    expect(mockFetchChapter).not.toHaveBeenCalled();
  });

  test('of two chapters tapped the last one opens, whichever comes first', async () => {
    const second = slow();
    await press('2. Part 2');
    const third = slow();
    await press('3. Part 3');
    await second();
    expect(pages()).toEqual(['Main', 'Work']);
    await third();
    expect(pages()).toEqual(['Main', 'Work', 'Reader']);
    expect(chapter()).toBe(2);
  });

  test('a chapter tapped twice opens once, as soon as it is there', async () => {
    const [first, again] = [slow(), slow()];
    await press('2. Part 2');
    await press('2. Part 2');
    await first();
    expect(pages()).toEqual(['Main', 'Work', 'Reader']);
    // Back from the reader before the second one has come.
    mockPages.pop();
    await again();
    expect(pages()).toEqual(['Main', 'Work']);
  });

  test('nor does it open twice when both come during a swipe that is given up', async () => {
    const [first, again] = [slow(), slow()];
    await press('2. Part 2');
    await press('2. Part 2');
    swipe();
    await first();
    await again();
    await act(async () => mockListeners.gestureCancel?.());
    expect(pages()).toEqual(['Main', 'Work', 'Reader']);
  });

  test('chapters open again after the way back from the reader', async () => {
    await press('2. Part 2');
    // Covered by the reader, and then on top again.
    act(() => mockListeners.transitionStart?.({ data: { closing: true } }));
    mockPages.pop();
    act(() => mockListeners.transitionStart?.({ data: { closing: false } }));
    await press('3. Part 3');
    expect(chapter()).toBe(2);
  });
});

describe('its tags are looked up again', () => {
  const revision = () => useTagTranslations.mock.lastCall[1].revision;

  test('each time the reader comes back', async () => {
    const first = revision();
    await draw();
    expect(revision()).toBe(first);
    mockVisit += 1;
    await draw();
    expect(revision()).not.toBe(first);
  });

  test('with Refresh, which shows what AO3 says of the work by now', async () => {
    const first = revision();
    mockWork = { ...WORK, kudos: 1969 };
    await act(async () => list().props.refreshControl.props.onRefresh());
    expect(texts(list())[2]).toContain('1,969\u00a0likes');
    expect(revision()).not.toBe(first);
  });
});

describe('the place in the chapters', () => {
  const views = () => list().findAll(({ type, props }) => type === 'View' && props.onLayout);
  const measure = (info, heading) => {
    const [work, details, chapters] = views();
    layout(details, { y: 330, height: info - 346 });
    layout(work, { y: 0, height: info });
    layout(chapters, { y: 0, height: heading });
  };
  const scroll = y => act(() => list().props.onScroll({ nativeEvent: { contentOffset: { y } } }));
  const offsets = () => mockScrollToOffset.mock.calls.map(([{ offset, animated }]) => (animated ? 'animated' : offset));
  const held = () => list().props.maintainVisibleContentPosition.minIndexForVisible;

  test('stays while tags and titles are translated above it, but not while the summary is in sight', () => {
    measure(640, 50);
    scroll(200);
    expect(held()).toBe(0);
    scroll(420);
    expect(held()).toBe(1);
    // Which is the heading: the chapters turned round under it do not take the page with them.
    act(() => button('Newest first').props.onPress());
    expect(held()).toBe(1);
    expect(texts(list()).slice(-3)).toEqual(['1. Part 1', '2. Part 2', '3. Part 3']);
    expect(offsets()).toEqual([]);
    // From 17 on Android may keep the last step of a fling to itself, and it counts only the rows
    // it has not taken out: with the work gone, the first chapter would be held.
    expect(list().props).toMatchObject({ scrollEventThrottle: 16, removeClippedSubviews: false });
  });

  test('stays when the window is made wider and narrower', async () => {
    measure(640, 50);
    scroll(1000);
    mockDetails = 400;
    await draw();
    expect(offsets()).toEqual([310]);
    scroll(310);
    mockDetails = 0;
    await draw();
    // Of another height now. The place holds until both parts are measured.
    const [work, , heading] = views();
    layout(work, { y: 0, height: 700 });
    scroll(1060);
    expect(offsets()).toEqual([310]);
    layout(heading, { y: 0, height: 60 });
    expect(offsets()).toEqual([310, 1070]);
    // Only once: what grows later is not a move of the page.
    layout(work, { y: 0, height: 740 });
    expect(offsets()).toHaveLength(2);
  });

  test('stays too where the parts are measured before the page has heard of the change', async () => {
    mockDetails = 400;
    await draw();
    scroll(310);
    mockDetails = 0;
    mockDrawn = () => {
      mockDrawn = undefined;
      const [work, , heading] = views();
      work.props.onLayout({ nativeEvent: { layout: { y: 0, height: 700 } } });
      heading.props.onLayout({ nativeEvent: { layout: { y: 0, height: 60 } } });
    };
    await draw();
    expect(offsets().at(-1)).toBe(1070);
  });

  test('the top of the chapters becomes the top of the page', async () => {
    mockDetails = 400;
    await draw();
    scroll(0);
    mockDetails = 0;
    await draw();
    measure(640, 50);
    expect(offsets().at(-1)).toBe(0);
  });

  test('from inside the part above them, the wide window shows the first chapter', async () => {
    measure(640, 50);
    scroll(100);
    mockDetails = 400;
    await draw();
    expect(offsets()).toEqual([0]);
  });
});

test('a work with little to say', async () => {
  mockWork = { ...WORK, tags: [], warnings: [], category: 'None', language: null, currentChapter: 1, chapterCount: 1 };
  mockWork.chapters = WORK.chapters.slice(0, 1);
  await act(async () => tree.update(<ChapterInfoScreen key="another" route={{ params }} />));
  const shown = texts(list());
  expect(shown[2].split('\n')[1]).toMatch(/^Updated \S+$/);
  expect(shown.slice(5)).toEqual(['Rating', 'Explicit', 'Chapters', '1 chapter', '1. Part 1']);
  expect(button('See all tags (0)')).toBeUndefined();
});
