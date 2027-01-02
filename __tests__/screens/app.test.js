// How a search gets from the search page to Browse and back: the app itself, with a stand-in for
// everything it imports that this is not about.
import React from 'react';
import fs from 'fs';
import path from 'path';
import { act, create } from 'react-test-renderer';

global.IS_REACT_ACT_ENVIRONMENT = true;

// A component that shows its children, a function without a result or a class, whatever is asked for.
const standIn = () => {
  const any = function ({ children } = {}) {
    return new.target ? undefined : children ?? null;
  };
  return new Proxy({ __esModule: true, default: any }, { get: (own, name) => own[name] ?? any });
};
const REAL = [
  'react', './components/app/places', './utils/currentSearch', './utils/newChapterPlace', './utils/notificationTaps',
  './utils/searchField', './utils/tablet', './utils/tokens',
];
const source = fs.readFileSync(path.join(__dirname, '../../main/app.jsx'), 'utf8');
for (const [, name] of source.matchAll(/(?:from|import) ['"]([^'"]+)['"]/g)) {
  if (!REAL.includes(name)) jest.doMock(name.replace(/^\.\//, '../../main/'), standIn);
}

let back;
// Who is told of a link, and of a tap on a notification: with the app in front, and otherwise.
const told = {};
// What index.js hands over.
let AppWrapper;
let mockLeaveField = () => {};
jest.doMock('react-native', () => {
  const nothing = { remove: () => {} };
  const own = {
    AppRegistry: { registerComponent: (_, app) => (AppWrapper = app()) },
    Appearance: { setColorScheme: () => {} },
    BackHandler: { addEventListener: (_, listener) => ((back = listener), nothing) },
    Keyboard: { dismiss: () => mockLeaveField() },
    Linking: { getInitialURL: async () => null, addEventListener: (_, listener) => ((told.link = listener), nothing) },
    Platform: { OS: 'ios', select: options => options.ios },
    StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    useColorScheme: () => 'light',
  };
  // The rest are its views.
  return new Proxy(own, { get: (_, name) => own[name] ?? (name === '__esModule' ? undefined : String(name)) });
});
jest.doMock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.doMock('react-native-notify-kit', () => ({
  __esModule: true,
  default: {
    onForegroundEvent: listener => (told.inFront = listener),
    onBackgroundEvent: listener => (told.behind = listener),
  },
  EventType: { PRESS: 1, DELIVERED: 3 },
}));
jest.doMock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }) => children,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.doMock('react-native-system-navigation-bar', () => ({ setNavigationColor: () => {} }));
// The key of the page that lies over the others.
let onTop;
// The pages opened over the places.
let over = [];
jest.doMock('@react-navigation/native', () => ({
  createNavigationContainerRef: () => ({
    isReady: () => true,
    canGoBack: () => false,
    dispatch: ({ type }) => type === 'POP_TO_TOP' && (over = []),
    getCurrentRoute: () => ({ key: onTop }),
    getRootState: () => ({ index: over.length }),
  }),
  NavigationContainer: ({ children }) => children,
  StackActions: { popToTop: () => ({ type: 'POP_TO_TOP' }) },
  useNavigation: () => ({ push: (name, params) => over.push({ name, ...params }) }),
}));
// What a page stands on. It shows beside the sidebar while that one slides.
let pageStyle;
jest.doMock('@react-navigation/native-stack', () => ({
  // Shows the first page, the one with the places.
  createNativeStackNavigator: () => ({
    Navigator: ({ children, screenOptions }) => (pageStyle = screenOptions.contentStyle, <>{React.createElement(children[0].props.component)}</>),
  }),
}));
jest.doMock('../../main/screens/Browse', () => 'Browse');
jest.doMock('../../main/screens/GlobalSearchScreen', () => 'Search');
jest.doMock('../../main/screens/Library', () => 'Library');
jest.doMock('../../main/screens/Update', () => 'Update');
jest.doMock('../../main/storage/Backups', () => ({ finishInterruptedRestore: async () => {}, deleteOldTemporaryBackups: () => {} }));
const showSavedLanguage = jest.fn();
jest.doMock('../../main/storage/LanguageManager', () => ({ showSavedLanguage }));
// What the database waits for before it opens.
let opening;
jest.doMock('../../main/storage/DatabaseManager', () => ({
  database: { open: async () => (await opening, {}), takeRestoreFinished: () => false, onlyMoved: ['work 7'] },
}));
let following;
jest.doMock('../../main/storage/onlyChapter', () => ({ keepOnlyChapters: async ([moved]) => moved === 'work 7' && following }));
const processQueue = jest.fn();
jest.doMock('../../main/downloads/DownloadManager', () => ({ processQueue }));
let settings = {};
jest.doMock('../../main/storage/dao/SettingsDAO', () => ({ SettingsDAO: class { getSettings = async () => settings; } }));
const getAll = jest.fn(async () => []);
jest.doMock('../../main/storage/dao/WorkDAO', () => ({ WorkDAO: class { getAll = getAll; } }));
jest.doMock('../../main/storage/jsonSearches', () => ({ setTempPreset: () => {} }));
jest.doMock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({ finishedOnboarding: true }) }));
const finishInterruptedLogout = jest.fn();
jest.doMock('../../main/web/account/logout', () => ({ finishInterruptedLogout }));
jest.doMock('../../main/translation/configStore', () => ({ initTranslationKeys: async () => {} }));
jest.doMock('../../main/utils/accessibility', () => ({ hiddenFromScreenReader: () => ({}), silenceIcons: () => {} }));
jest.doMock('../../main/utils/shell', () => ({
  loadSidebar: async () => {},
  ShellReady: React.createContext(true),
  useOwnTitle: () => false,
  useShell: () => ({ kind: 'bar' }),
}));
jest.doMock('../../main/utils/themeChoice', () => ({ schemeFor: () => 'light', themeFor: () => ({ backgroundColor: 'the colour of the theme' }) }));
jest.doMock('../../main/utils/useDisplaySettings', () => ({ useDisplaySettings: () => ({}) }));
jest.doMock('../../main/utils/wideLayout', () => ({ useWideLayout: () => ({ columns: 1 }) }));
// What AO3 is asked first about a tag.
let answer;
jest.doMock('../../main/web/other/tagUtils', () => ({ checkTagCanonical: () => new Promise(done => (answer = done)) }));

require('../../index');
const { takeFirstPage } = require('../../main/utils/currentSearch');

let tree;
const start = () =>
  act(async () => {
    tree = create(<AppWrapper />, { createNodeMock: () => ({ focus: () => {}, blur: () => {} }) });
  });
beforeEach(() => {
  over = [];
  settings = {};
  return start();
});
afterEach(() => act(() => tree.unmount()));

const PLACES = ['Library', 'Search', 'Browse', 'Update'];
const place = () => tree.root.find(({ type }) => PLACES.includes(type));
const box = () => tree.root.findByType('TextInput').props;
// Which page is on show, and what stands in the search box.
const shown = () => [place().type, box().value];
const type = words =>
  act(async () => {
    box().onFocus();
    box().onChangeText(words);
  });
const goBack = () => {
  let handled;
  act(() => {
    handled = back();
  });
  return handled;
};
const arrow = () => tree.root.findAllByProps({ accessibilityLabel: 'general_back' })[0];

test('a page stands on the colour of the theme, not on the light grey of the navigation', () => {
  expect(pageStyle).toEqual({ backgroundColor: 'the colour of the theme' });
});

test('a list opens with the words that led to it, and Back leads to the search page', async () => {
  expect(shown()).toEqual(['Library', '']);
  await type('tea');
  expect(shown()).toEqual(['Search', 'tea']);
  await act(async () => place().props.openSearch({ fandoms: [{ id: '1', name: 'Tea' }] }));
  expect(shown()).toEqual(['Browse', 'tea']);
  expect(takeFirstPage()).toBeUndefined();

  expect(goBack()).toBe(true);
  expect(shown()).toEqual(['Search', 'tea']);
  expect(goBack()).toBe(true);
  expect(shown()).toEqual(['Library', '']);
  // From here it leaves the app.
  expect(goBack()).toBe(false);
});

test('works that are there already go with their own words, not with those typed since', async () => {
  await type('coffee');
  await act(async () => place().props.openSearch({ anyField: 'tea' }, { typed: 'tea', firstPage: 'its works' }));
  expect(shown()).toEqual(['Browse', 'tea']);
  expect(takeFirstPage()).toBe('its works');
  act(() => arrow().props.onPress());
  expect(shown()).toEqual(['Search', 'coffee']);
});

test('a tag of the library leads to a list without words, and Back does not lead to a search', async () => {
  await type('tea');
  goBack();
  expect(shown()).toEqual(['Library', '']);
  act(() => void place().props.openTagSearch('Fluff'));
  await act(async () => answer());
  expect(shown()).toEqual(['Browse', '']);
  expect(arrow()).toBeUndefined();
  expect(goBack()).toBe(false);
});

test('who opens a chapter before AO3 has answered about a tag stays in it', async () => {
  onTop = 'work';
  act(() => void place().props.openTagSearch('Fluff'));
  onTop = 'chapter';
  await act(async () => answer());
  expect(place().type).toBe('Library');
});

test('so does who goes to another place of the app', async () => {
  await type('tea');
  act(() => void place().props.openTagSearch('Fluff'));
  goBack();
  await act(async () => answer());
  expect(shown()).toEqual(['Library', '']);
});

test('a name that iOS would correct as the field is left stays as it is, and the works come', async () => {
  await type('aizawa');
  // iOS puts its word in the place of the typed one, and says so like typing.
  mockLeaveField = () => { if (box().autoCorrect !== false) box().onChangeText('aircraft'); };
  act(() => void place().props.openTagSearch('Fluff'));
  mockLeaveField = () => {};
  await act(async () => answer());
  expect(shown()).toEqual(['Browse', 'aizawa']);
});

test('and who goes on typing', async () => {
  await type('tea');
  act(() => void place().props.openTagSearch('Fluff'));
  await type('teapot');
  await act(async () => answer());
  expect(shown()).toEqual(['Search', 'teapot']);
});

test('the library shows only what matches a search when the search page leads to it, and else all', async () => {
  const filter = () => [place().type, place().props.searchTerm, box().value];
  const tab = name => {
    const tabs = tree.root.findAll(({ type: view, props }) => view === 'TouchableOpacity' && props.accessibilityState);
    act(() => tabs.find(it => it.findAllByProps({ children: `navigation_${name}` }).length).props.onPress());
  };
  await type('tea');
  tab('library');
  expect(filter()).toEqual(['Library', '', '']);

  await type('tea');
  act(() => {
    place().props.setLibraryWords('tea');
    place().props.setActiveScreen('library');
  });
  expect(filter()).toEqual(['Library', 'tea', 'tea']);
  tab('update');
  tab('library');
  expect(filter()).toEqual(['Library', '', '']);
});

test.each([
  ['/works/5', '5'],
  ['/works/5?view_adult=true', '5'],
  ['/works/5#comments', '5'],
  ['/works/5/chapters/8?view_adult=true#workskin', '5'],
  ['/works/search?work_search[query]=tea', undefined],
])('a link of AO3 opens its work and nothing else: %s', async (address, workId) => {
  const url = `https://archiveofourown.org${address}`;
  await act(async () => told.link({ url }));
  expect(over).toEqual(workId ? [expect.objectContaining({ name: 'Work', workId, url })] : []);
});

test('the last search of a tablet leads back to its words, which the search page has not heard of', async () => {
  await act(async () => place().props.openSearch({ anyField: 'tea' }, { typed: 'tea' }));
  goBack();
  expect(shown()).toEqual(['Search', 'tea']);
});

test('the app starts without the search of its last run, though its modules may still be there', async () => {
  await type('tea');
  await act(async () => place().props.openSearch({ anyField: 'tea' }, { firstPage: 'its works' }));
  act(() => tree.unmount());
  await start();
  const tabs = tree.root.findAll(({ type: view, props }) => view === 'TouchableOpacity' && props.accessibilityState);
  const browse = tabs.find(tab => tab.findAllByProps({ children: 'navigation_browse' }).length);
  act(() => browse.props.onPress());
  expect(shown()).toEqual(['Browse', '']);
  expect(takeFirstPage()).toBeUndefined();
});

// Android's restart after a restore keeps the modules, and with them the language from before.
test('the app shows the language that is stored at each start, once an interrupted restore is finished', async () => {
  act(() => tree.unmount());
  showSavedLanguage.mockClear();
  let finish;
  const restore = jest
    .spyOn(require('../../main/storage/Backups'), 'finishInterruptedRestore')
    .mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
  await start();
  expect(showSavedLanguage).not.toHaveBeenCalled();
  await act(async () => finish(false));
  expect(showSavedLanguage).toHaveBeenCalledTimes(1);
  expect(place().type).toBe('Library');
  restore.mockRestore();
});

// The files and translations of chapters that have another id since the library was opened.
test('the rest of a logout that was cut off is done when the app starts', () => {
  expect(finishInterruptedLogout).toHaveBeenCalled();
});

test('what belongs to the library has followed before a page or a download looks for it', async () => {
  act(() => tree.unmount());
  processQueue.mockClear();
  let followed;
  following = new Promise(resolve => (followed = resolve));
  await start();
  expect(tree.root.findAll(({ type: view }) => PLACES.includes(view)).length).toBe(0);
  expect(processQueue).not.toHaveBeenCalled();
  await act(async () => followed());
  expect(place().type).toBe('Library');
  expect(processQueue).toHaveBeenCalledTimes(1);
});

// There can be thousands of them, each read by itself. The library reads its own page.
test('the library and the waiting downloads wait for the settings, but not for a read of all stored works', async () => {
  act(() => tree.unmount());
  processQueue.mockClear();
  getAll.mockClear();
  let read;
  settings = new Promise(resolve => (read = resolve));
  await start();
  expect(tree.root.findAll(({ type: view }) => PLACES.includes(view)).length).toBe(0);
  expect(processQueue).not.toHaveBeenCalled();
  await act(async () => read({ viewMode: 'small' }));
  expect([place().type, place().props.viewMode]).toEqual(['Library', 'small']);
  expect(processQueue).toHaveBeenCalledTimes(1);
  expect(getAll).not.toHaveBeenCalled();
});

describe('a tap on a notification', () => {
  const PRESS = 1;
  const DELIVERED = 3;
  const newChapters = { id: 'work_5', data: { action: 'OPEN_WORK', workId: '5', chapterNumber: 16 } };
  const tap = (notification, { how = 'inFront', event = PRESS } = {}) =>
    act(async () => told[how]({ type: event, detail: { notification } }));
  const pages = () => over.map(({ name, workId, loadChapter }) => [name, workId, loadChapter]);

  test.each(['inFront', 'behind'])('opens the work at its first new chapter, over what was on show (%s)', async how => {
    await type('tea');
    over = [{ name: 'Reader', workId: '4' }];
    await tap(newChapters, { how });
    expect(pages()).toEqual([['Reader', '4', undefined], ['Work', '5', 15]]);
    expect(shown()).toEqual(['Search', 'tea']);
  });

  // AO3 counts a draft that only its author sees, too: the number is not the place in the list.
  test('opens the chapter by its id where the notification has it', async () => {
    await tap({ ...newChapters, data: { ...newChapters.data, chapterID: '71' } });
    expect(pages()).toEqual([['Work', '5', undefined]]);
    expect(over[0].url).toBe('https://archiveofourown.org/works/5/chapters/71');
  });

  test('waits for the library when it starts the app, and is followed once', async () => {
    act(() => tree.unmount());
    await tap(newChapters, { how: 'behind' });
    let open;
    opening = new Promise(resolve => (open = resolve));
    await start();
    expect(pages()).toEqual([]);
    await act(async () => open());
    expect(pages()).toEqual([['Work', '5', 15]]);
    expect(over[0].workDAO).toBeTruthy();
    act(() => tree.unmount());
    await start();
    expect(pages()).toHaveLength(1);
  });

  test('opens nothing hours later, when the reader left before the library was open', async () => {
    act(() => tree.unmount());
    await tap(newChapters, { how: 'behind' });
    const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 3600 * 1000);
    await start();
    later.mockRestore();
    expect(pages()).toEqual([]);
  });

  test.each(['updateComplete', 'group_summary'])('about all works leads to the updates (%s)', async id => {
    await tap(newChapters);
    act(() => tree.root.findByProps({ accessibilityLabel: 'component_side_menu_title' }).props.onPress());
    const menu = () => tree.root.find(({ props }) => 'isOpen' in props).props.isOpen;
    expect(menu()).toBe(true);
    await tap({ id });
    expect(pages()).toEqual([]);
    expect(place().type).toBe('Update');
    expect(menu()).toBe(false);
    // Who is there already sees the new ones, too: this has the page read its list again.
    const { newsTaps } = place().props;
    await tap({ id });
    expect(place().props.newsTaps).not.toBe(newsTaps);
  });

  test('about anything else only opens the app', async () => {
    await tap({ id: 'download_summary' });
    await tap(newChapters, { event: DELIVERED });
    expect(pages()).toEqual([]);
    expect(shown()).toEqual(['Library', '']);
  });
});
