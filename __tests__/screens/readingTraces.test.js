// What reading a work leaves behind, over the real database: in incognito mode nothing, in no table.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { phoneDb } from '../helpers/phoneDb';
import ChapterReader from '../../main/screens/chapterReader';
import { ReaderWrapper } from '../../main/screens/readerScreen';
import { addToDownloadQueue } from '../../main/downloads/DownloadQueue';
import { database } from '../../main/storage/DatabaseManager';
import { ChapterDAO } from '../../main/storage/dao/ChapterDAO';
import { HistoryDAO } from '../../main/storage/dao/HistoryDAO';
import { LibraryDAO } from '../../main/storage/dao/LibraryDAO';
import { ProgressDAO } from '../../main/storage/dao/ProgressDAO';
import { SettingsDAO } from '../../main/storage/dao/SettingsDAO';
import { themes } from '../../main/utils/themes';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockAppState = new Set();
let mockState = 'active';
jest.mock('react-native', () => ({
  AccessibilityInfo: {},
  AppState: {
    get currentState() { return mockState; },
    addEventListener: (event, listener) => {
      mockAppState.add(listener);
      return { remove: () => mockAppState.delete(listener) };
    },
  },
  ActivityIndicator: 'ActivityIndicator',
  Animated: { Value: class {}, View: 'Animated.View', timing: () => ({ start: () => {} }) },
  Dimensions: { get: () => ({ width: 360, height: 800 }) },
  Linking: {},
  Platform: { OS: 'android', select: options => options.android ?? options.default },
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: styles => styles, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  useWindowDimensions: () => ({ width: 360, height: 800 }),
  View: 'View',
}));
let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('react-native-system-navigation-bar', () => ({ setNavigationColor: () => {} }));
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: 'GestureHandlerRootView' }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle' }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => {
  const t = key => key;
  return { useTranslation: () => ({ t }) };
});
let mockFocused = true;
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => mockFocused, useNavigation: () => ({ goBack: () => {} }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null }));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/AccessibleSlider', () => 'Slider');
jest.mock('../../main/components/Reader/GestureIndicator', () => 'GestureIndicator');
jest.mock('../../main/components/Reader/ReaderChapters', () => 'ReaderChapters');
jest.mock('../../main/components/Reader/ReaderDisplay', () => ({ ReaderDisplay: 'ReaderDisplay', ReaderSheet: 'ReaderSheet' }));
jest.mock('../../main/components/Reader/commentsScreen', () => ({ CommentsScreen: 'CommentsScreen' }));
jest.mock('../../main/components/Reader/ReaderPanel', () => ({ __esModule: true, default: 'ReaderPanel', PanelHeader: 'PanelHeader' }));
const mockTranslation = jest.fn(() => ({ onMessage: () => false, onPageReady: () => {}, script: '', keys: [] }));
jest.mock('../../main/screens/translation/useChapterTranslation', () => ({
  useChapterTranslation: props => mockTranslation(props),
}));
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: jest.fn() }));
jest.mock('../../main/downloads/DownloadQueue', () => ({ addToDownloadQueue: jest.fn() }));
jest.mock('../../main/reader/chineseFonts', () => ({ useChineseFonts: () => [{}, () => false] }));
jest.mock('../../main/reader/usePageType', () => ({ usePageType: () => 'body{}' }));
jest.mock('../../main/reader/wordRules', () => ({ applyWordReplaceRules: async html => html.replace('Two', '2') }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
let mockAhead; // "Download while reading": so many chapters
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({ downloadWhileReading: mockAhead }) }));
jest.mock('../../main/utils/accessibility', () => ({ hiddenFromScreenReader: () => ({}), useScreenReader: () => false }));
let mockQuit;
jest.mock('../../main/utils/beforeQuit', () => ({ useBeforeQuit: save => { mockQuit = save; } }));
jest.mock('../../main/utils/inAppBrowser', () => ({}));
jest.mock('../../main/utils/keyCommands', () => ({ useKeyCommands: () => {} }));
jest.mock('../../main/utils/readerPanels', () => ({
  useReaderPanels: () => ({ left: { where: 'away' }, right: { where: 'away' }, toggle: () => {}, close: () => {} }),
}));
jest.mock('../../main/utils/readingScreen', () => ({ dressDialog: () => {}, useReadingScreen: () => () => {} }));
jest.mock('../../main/utils/useBack', () => ({ useBack: () => {} }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
const mockFetch = jest.fn(async () => '<p>Two</p>');
jest.mock('../../main/web/worksScreen/fetchChapter', () => ({ fetchChapterWithTheme: () => mockFetch() }));
jest.mock('../../main/web/other/kudoRequest', () => jest.fn());

let tree;
const told = []; // what the page of the chapter was told
const createNodeMock = ({ type }) => (type === 'WebView' ? { injectJavaScript: js => told.push(js) } : null);
const say = (type, chapterID, data) =>
  act(async () => {
    tree.root.findByType('WebView').props.onMessage({
      nativeEvent: { data: JSON.stringify({ type, key: `7:${chapterID}`, ...data }) },
    });
  });
const moveIn = async chapterID => {
  await say('webview-ready', chapterID);
  await say('restored', chapterID);
  await say('scroll', chapterID, { progress: 0.5, anchor: { seg: 3, offset: 0 } });
  await act(async () => { jest.advanceTimersByTime(5000); });
};
const everyTable = () => {
  const names = mockDb.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  return Object.fromEntries(names.map(({ name }) => [name, mockDb.raw.prepare(`SELECT * FROM ${name}`).all()]));
};
const incognito = on => mockDb.raw.exec(`UPDATE settings SET isIncognitoMode = ${Number(on)}`);
const open = async (ids = [71, 72, 73]) => {
  const db = await database.open();
  const params = {
    initialChapterData: { workId: '7', workTitle: 'Work', chapterIndex: 0, chapterId: ids[0], htmlContent: '<p>One</p>', hasNextChapter: ids.length > 1 },
    chapterList: ids.map(id => ({ id, title: `Chapter ${id}` })),
    currentTheme: themes.light,
    historyDAO: new HistoryDAO(db),
    libraryDAO: new LibraryDAO(db),
    progressDAO: new ProgressDAO(db),
    settingsDAO: new SettingsDAO(db),
  };
  const navigation = { isFocused: () => mockFocused };
  const page = () => <ReaderWrapper route={{ params }} navigation={navigation} />;
  await act(async () => { tree = create(page(), { createNodeMock }); });
  return { again: () => act(async () => { tree.update(page()); }) };
};
// Reads in one chapter, goes on to the next, reads there and leaves. Tells which tables that changed.
const read = async isIncognitoMode => {
  incognito(isIncognitoMode);
  const before = everyTable();
  await open();
  await moveIn(71);
  await act(async () => tree.root.findByType(ChapterReader).props.onNextChapter());
  expect(tree.root.findByType(ChapterReader).props.chapterID).toBe(72);
  await moveIn(72);
  await act(async () => tree.unmount());
  const after = everyTable();
  return Object.keys(after).filter(name => JSON.stringify(after[name]) !== JSON.stringify(before[name])).sort();
};

beforeEach(async () => {
  mockAhead = 1;
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await database.close();
  mockDb = phoneDb();
  await database.open();
  mockDb.raw.exec("INSERT INTO library (workId, dateAdded, collection, readIndex) VALUES ('7', 1, 'Default', 0), ('8', 2, 'Default', 5)");
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('reading is kept: the places, the chapter read last, the history and the order of the library', async () => {
  expect(await read(false)).toEqual(['history', 'last_read', 'library', 'progress_entries']);
  // With "Download while reading" on, the chapter ahead comes too.
  expect(addToDownloadQueue.mock.calls).toEqual([[{ workId: '7', chapterId: 73 }]]);
  // The translation stores which chapters are stopped, and the author's wish on a page, which no word rule changes.
  expect(mockTranslation).toHaveBeenLastCalledWith(expect.objectContaining({ isIncognitoMode: false, html: '<p>Two</p>' }));
});

test('"Download while reading" counts as it is set by now, not when the work was opened', async () => {
  await open();
  mockAhead = 0;
  await act(async () => tree.root.findByType(ChapterReader).props.onNextChapter());
  await act(async () => tree.unmount());
  expect(addToDownloadQueue).not.toHaveBeenCalled();
});

test('reading in incognito mode leaves everything as it was', async () => {
  expect(await read(true)).toEqual([]);
  expect(addToDownloadQueue).not.toHaveBeenCalled();
  expect(mockTranslation).toHaveBeenLastCalledWith(expect.objectContaining({ isIncognitoMode: true }));
});

// A link in the text to another chapter of the work.
const follow = async (from, to) => {
  await say('link', from, { url: `https://archiveofourown.org/works/7/chapters/${to}` });
  expect(tree.root.findByType(ChapterReader).props.chapterID).toBe(to);
};

test('the chapter that a link leads away from keeps its place, though the reader had just come there', async () => {
  incognito(false);
  await open();
  await say('webview-ready', 71);
  await say('scroll', 71, { progress: 0.5, anchor: { seg: 3, offset: 0 } });
  await follow(71, 73);
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(everyTable().progress_entries).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
  await act(async () => tree.unmount());
});

test('in incognito mode a link to another chapter leaves nothing behind either', async () => {
  incognito(true);
  const before = everyTable();
  await open();
  await moveIn(71);
  await follow(71, 73);
  await moveIn(73);
  await act(async () => tree.unmount());
  expect(everyTable()).toEqual(before);
});

// The sidebar has the switch, beside a page that lies over the reader: Preferences, by its keys.
const switchOver = async (reader, on) => {
  mockFocused = false;
  await reader.again();
  incognito(on);
  mockFocused = true;
  await reader.again();
};
const place = () => everyTable().progress_entries;
// As a visit to the page of the work stores its chapters.
const store = async ids =>
  new ChapterDAO(await database.open()).syncChaptersForWork('7', ids.map((id, i) => ({ id, workId: '7', number: i + 1, name: '', date: 1 })));

test('incognito mode counts from the moment it is switched on, in the middle of a chapter', async () => {
  incognito(false);
  const reader = await open();
  await moveIn(71);
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
  await switchOver(reader, true);
  expect(JSON.stringify(tree.toJSON())).toContain('reader_incognito_mode');
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
});

test('a chapter only opened in incognito mode goes to its place when that is switched off', async () => {
  incognito(true);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.8)");
  const reader = await open();
  const told = jest.spyOn(tree.root.findByType(ChapterReader).props.progressDAO, 'getPosition');
  await switchOver(reader, false);
  expect(told).toHaveBeenCalledTimes(1);
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.8 }]);
});

test('and so does switching it off, which does not move the page', async () => {
  incognito(true);
  const reader = await open();
  await moveIn(71);
  expect(place()).toEqual([]);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.1)");
  const told = jest.spyOn(tree.root.findByType(ChapterReader).props.progressDAO, 'getPosition');
  await switchOver(reader, false);
  expect(told).not.toHaveBeenCalled();
  // Where the page got to in that mode is not saved when the app is closed now.
  await act(async () => mockQuit());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.1 }]);
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
});

// The database gives no answer about the settings, until what this returns is called.
const lockSettings = () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const { executeSql } = mockDb;
  mockDb.executeSql = async (sql, params) => {
    if (sql.includes('FROM settings')) throw new Error('database is locked (code 5)');
    return executeSql(sql, params);
  };
  return () => { mockDb.executeSql = executeSql; };
};

test.each([[true], [false]])('as long as the settings cannot be read nothing is stored, for incognito mode can be on (it is: %s)', async on => {
  incognito(on);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.2)");
  const before = everyTable();
  const unlock = lockSettings();
  await open();
  // The chapter is at its place all the same.
  expect(tree.root.findByType('Slider').props.value).toBe(0.2);
  await moveIn(71);
  await act(async () => mockQuit());
  expect(everyTable()).toEqual(before);
  // They are asked for again, and the page stays where it is.
  unlock();
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(tree.root.findByType('Slider').props.value).toBe(0.5);
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  await act(async () => tree.unmount());
  if (on) expect(everyTable()).toEqual(before);
  else expect(everyTable()).toMatchObject({ history: [{ workId: '7' }], last_read: [{ chapterID: 71 }], progress_entries: [{ progress: 0.9 }] });
});

test('nor is anything once they cannot be read again after a page that lay over the reader', async () => {
  incognito(false);
  const reader = await open();
  await moveIn(71);
  const unlock = lockSettings();
  await switchOver(reader, true);
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  await act(async () => { jest.advanceTimersByTime(4000); });
  await act(async () => mockQuit());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
  unlock();
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(JSON.stringify(tree.toJSON())).toContain('reader_incognito_mode');
  // What was on stays on.
  lockSettings();
  await switchOver(reader, true);
  expect(JSON.stringify(tree.toJSON())).toContain('reader_incognito_mode');
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
  // A reader that is closed asks no more.
  const asked = jest.spyOn(SettingsDAO.prototype, 'getSettings');
  await act(async () => { jest.advanceTimersByTime(60000); });
  expect(asked).not.toHaveBeenCalled();
});

test.each([['on'], ['not known']])('a place that was reached while incognito mode was %s is not stored after that either', async mode => {
  incognito(false);
  const reader = await open();
  await moveIn(71);
  const save = jest.spyOn(ProgressDAO.prototype, 'set');
  const unlock = mode === 'not known' ? lockSettings() : () => {};
  await switchOver(reader, true);
  // Nor is the one from before stored again: the chapter would count as the one that was read last.
  await act(async () => mockQuit());
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  unlock();
  await switchOver(reader, false);
  // Neither as the text gets larger, nor as the app is closed.
  await say('scroll', 71, { progress: 0.88, anchor: { seg: 9, offset: 0.1 }, moved: 'text' });
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => mockQuit());
  expect(save).not.toHaveBeenCalled();
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
  await say('scroll', 71, { progress: 1, anchor: { seg: 10, offset: 0 } });
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 1 }]);
});

test.each([['on'], ['not known']])('a place from just before is stored when the Mac app is quit within a second, though incognito mode is %s by then', async mode => {
  incognito(false);
  const reader = await open();
  await moveIn(71);
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  if (mode === 'not known') lockSettings();
  await switchOver(reader, true);
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
  // It may not be the place any more by then.
  await say('scroll', 71, { progress: 0.95, anchor: { seg: 10, offset: 0 } });
  // The app waits for what this returns.
  let quitting;
  await act(async () => { quitting = mockQuit(); await quitting; });
  expect(quitting).toBeInstanceOf(Promise);
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
  const save = jest.spyOn(ProgressDAO.prototype, 'set');
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => mockQuit());
  await act(async () => tree.unmount());
  expect(save).not.toHaveBeenCalled();
});

// There is nowhere to scroll in it: going on tells that it was read.
test.each([['off', 1], ['on', 0], ['not known', 0]])('a chapter that fits in the window is noted as read by whoever goes on while incognito mode is %s', async (mode, times) => {
  incognito(false);
  const reader = await open();
  await say('webview-ready', 71);
  await say('fits', 71);
  if (mode === 'not known') lockSettings();
  await switchOver(reader, mode === 'on');
  await say('swipeEnd', 71, { next: true, distance: 200 });
  expect(tree.root.findByType(ChapterReader).props.chapterID).toBe(72);
  await act(async () => tree.unmount());
  expect(place()).toHaveLength(times);
});

test.each([['on'], ['not known']])('so is one that was opened while incognito mode was %s, by whoever goes on once that is off', async mode => {
  incognito(mode === 'on');
  const unlock = mode === 'not known' ? lockSettings() : () => {};
  const reader = await open();
  await say('webview-ready', 71);
  await say('fits', 71);
  unlock();
  await switchOver(reader, false);
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => mockQuit());
  expect(place()).toEqual([]);
  await say('swipeEnd', 71, { next: true, distance: 200 });
  expect(tree.root.findByType(ChapterReader).props.chapterID).toBe(72);
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 1 }]);
});

test('but not one that could be scrolled after that, as its text got larger', async () => {
  incognito(true);
  const reader = await open();
  await say('webview-ready', 71);
  await say('fits', 71);
  await say('scroll', 71, { progress: 0.4, anchor: { seg: 3, offset: 0 } });
  await switchOver(reader, false);
  await say('swipeEnd', 71, { next: true, distance: 200 });
  await act(async () => tree.unmount());
  expect(place()).toEqual([]);
});

test('nor is the last chapter noted in incognito mode, where nobody can go on', async () => {
  incognito(true);
  await open([71]);
  await say('webview-ready', 71);
  await say('fits', 71);
  await act(async () => mockQuit());
  await act(async () => tree.unmount());
  expect(place()).toEqual([]);
});

// The next chapter does not come, and the reader goes back from the page that says so.
const goOnInVain = async (from = 71, goOn = () => act(async () => tree.root.findByType(ChapterReader).props.onNextChapter())) => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockFetch.mockRejectedValueOnce(new Error('Network Error'));
  await goOn();
  expect(tree.root.findAllByType('WebView')).toEqual([]);
  told.length = 0;
  const back = tree.root.findAllByType('TouchableOpacity').find(it => it.findAllByProps({ children: 'general_back' }).length);
  await act(async () => back.props.onPress());
  await say('webview-ready', from);
  expect(told.join()).toContain('restorePosition');
};

test.each([[true], [false], ['not known']])('back from a chapter that did not come, the one before stands where it was (incognito: %s)', async on => {
  incognito(on === true);
  if (on === 'not known') lockSettings();
  await open();
  await moveIn(71);
  const before = everyTable();
  await goOnInVain();
  expect(told.join()).toContain('"progress":0.5');
  await act(async () => tree.unmount());
  if (on) expect(everyTable()).toEqual(before);
});

test.each([['on'], ['not known']])('and that place, reached while incognito mode was %s, is not stored after that either', async mode => {
  incognito(mode === 'on');
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.2)");
  const unlock = mode === 'not known' ? lockSettings() : () => {};
  const reader = await open();
  await moveIn(71);
  await goOnInVain();
  await say('restored', 71);
  unlock();
  await switchOver(reader, false);
  // The text gets larger, in a paragraph higher than the window.
  await say('scroll', 71, { progress: 0.48, anchor: { seg: 3, offset: 0.02 }, moved: 'text' });
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => mockQuit());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.2 }]);
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
});

test.each([
  ['on', ''],
  ['not known', ''],
  ['on', ', and the text has got larger since'],
])('also where it was read to while incognito mode was %s, which is off by now%s', async (mode, larger) => {
  incognito(mode === 'on');
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.1)");
  const unlock = mode === 'not known' ? lockSettings() : () => {};
  const reader = await open();
  await moveIn(71);
  unlock();
  await switchOver(reader, false);
  if (larger) await say('scroll', 71, { progress: 0.48, anchor: { seg: 3, offset: 0.02 }, moved: 'text' });
  // Also a second time.
  for (let i = 0; i < 2; i++) {
    await goOnInVain();
    expect(told.join()).toContain('"progress":0.5');
    await say('restored', 71);
  }
  // Or after a look into the next chapter.
  await act(async () => tree.root.findByType(ChapterReader).props.onNextChapter());
  await say('webview-ready', 72);
  told.length = 0;
  await act(async () => tree.root.findByType(ChapterReader).props.onPreviousChapter());
  await say('webview-ready', 71);
  expect(told.join()).toContain('"progress":0.5');
  await act(async () => mockQuit());
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.1 }]);
});

test.each([['off'], ['on again'], ['not known']])('and not where it was before incognito mode was switched off (it is %s now)', async now => {
  incognito(true);
  const reader = await open();
  await moveIn(71);
  await switchOver(reader, false);
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  if (now === 'not known') lockSettings();
  if (now !== 'off') await switchOver(reader, now === 'on again');
  await goOnInVain();
  expect(told.join()).toContain('"progress":0.9');
  await act(async () => tree.unmount());
});

test.each([['on'], ['on since then'], ['not known']])('nor at its end, where the reader goes on to it again from further back (incognito: %s)', async mode => {
  const turn = way => act(async () => tree.root.findByType(ChapterReader).props[way]());
  incognito(mode === 'on');
  if (mode === 'not known') lockSettings();
  const reader = await open([71, 72, 73, 74]);
  await turn('onNextChapter');
  await turn('onNextChapter');
  await say('webview-ready', 73);
  await say('scroll', 73, { progress: 1, anchor: { seg: 9, offset: 0 } });
  await turn('onPreviousChapter');
  await turn('onPreviousChapter');
  if (mode === 'on since then') await switchOver(reader, true);
  await turn('onNextChapter');
  await turn('onNextChapter');
  told.length = 0;
  await say('webview-ready', 73);
  expect(told.join()).toContain('tdmGestures');
  expect(told.join()).not.toContain('restorePosition');
  // It is at its end again after somebody has moved there.
  await say('scroll', 73, { progress: 1, anchor: { seg: 9, offset: 0 } });
  await goOnInVain(73);
  expect(told.join()).toContain('"progress":1');
  await act(async () => tree.unmount());
});

// It was read to its end earlier; this time it stood at its start.
test.each([
  ['in incognito mode, which is off since then', true],
  ['before, and incognito mode is on since then', false],
])('nor after a look into the next one from there (read to its end %s)', async (_name, on) => {
  const turn = way => act(async () => tree.root.findByType(ChapterReader).props[way]());
  incognito(on);
  if (!on) mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 72, 1)");
  const reader = await open();
  await follow(71, 72);
  await say('webview-ready', 72);
  await say('restored', 72);
  if (on) await say('scroll', 72, { progress: 1, anchor: { seg: 9, offset: 0 } });
  await follow(72, 71);
  await switchOver(reader, !on);
  await turn('onNextChapter');
  await turn('onNextChapter');
  told.length = 0;
  await turn('onPreviousChapter');
  await say('webview-ready', 72);
  expect(told.join()).toContain('tdmGestures');
  expect(told.join()).not.toContain('restorePosition');
  await act(async () => tree.unmount());
});

// Nobody has scrolled in it: it stands at its stored place.
test('and so does one that was only opened, where incognito mode has been switched on since', async () => {
  incognito(false);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.8)");
  const reader = await open();
  await say('webview-ready', 71);
  await say('restored', 71);
  // Another reader of this chapter has saved a newer place, which it has at the next opening.
  await act(async () => new ProgressDAO(await database.open()).set('7', 71, 0.9, null));
  await goOnInVain();
  await say('restored', 71);
  await switchOver(reader, true);
  await goOnInVain();
  expect(told.join()).toContain('"progress":0.9');
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
});

test('and the one before it still does after a look into the next one, which was begun earlier', async () => {
  incognito(false);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 72, 0.3)");
  const reader = await open();
  await moveIn(71);
  await act(async () => tree.root.findByType(ChapterReader).props.onNextChapter());
  await say('webview-ready', 72);
  await say('restored', 72);
  await switchOver(reader, true);
  told.length = 0;
  await act(async () => tree.root.findByType(ChapterReader).props.onPreviousChapter());
  await say('webview-ready', 71);
  expect(told.join()).toContain('"progress":0.5');
  await act(async () => tree.unmount());
});

test.each([[''], [', also after reading there in incognito mode']])('but one that was stored gives way to a newer one from another reader of the chapter%s', async before => {
  incognito(!!before);
  const reader = await open();
  await moveIn(71);
  if (before) {
    await switchOver(reader, false);
    await say('scroll', 71, { progress: 0.6, anchor: { seg: 4, offset: 0 } });
    await act(async () => { jest.advanceTimersByTime(5000); });
  }
  await act(async () => new ProgressDAO(await database.open()).set('7', 71, 0.9, null));
  await goOnInVain();
  expect(told.join()).toContain('"progress":0.9');
  await act(async () => tree.unmount());
});

// Smaller text brings its end into the window, and the reader goes on from there.
test.each([
  ['read to in incognito mode, which is off by then', true],
  ['stored, and incognito mode is on since then', false],
])('nor where it was %s, once its end was stored', async (_name, on) => {
  incognito(on);
  if (!on) mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 72, 0.9)");
  const reader = await open();
  await follow(71, 72);
  await say('webview-ready', 72);
  await say('restored', 72);
  if (on) {
    await say('scroll', 72, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
    await switchOver(reader, false);
  }
  await say('scroll', 72, { progress: 1, anchor: { seg: 8, offset: 0 }, moved: false });
  await say('swipeEnd', 72, { next: true, distance: 200 });
  expect(place()).toMatchObject([{ chapterID: 72, progress: 1 }]);
  await follow(73, 71);
  if (!on) await switchOver(reader, true);
  told.length = 0;
  await act(async () => tree.root.findByType(ChapterReader).props.onNextChapter());
  await say('webview-ready', 72);
  expect(told.join()).toContain('tdmGestures');
  expect(told.join()).not.toContain('restorePosition');
  await act(async () => tree.unmount());
});

const turnTo = async (way, id) => {
  await act(async () => tree.root.findByType(ChapterReader).props[way === 'next' ? 'onNextChapter' : 'onPreviousChapter']());
  told.length = 0;
  await say('webview-ready', id);
};

// The save waits for a second, and the database can take its time.
test.each([['waits', false], ['is on its way', true]])('a place from incognito mode is not given up for the one before it, whose save still %s', async (_name, begun) => {
  incognito(false);
  const reader = await open();
  await say('webview-ready', 71);
  const { executeSql } = mockDb;
  let done = () => {};
  mockDb.executeSql = (sql, params) =>
    sql.includes('INTO progress_entries') ? new Promise(resolve => { done = () => resolve(executeSql(sql, params)); }) : executeSql(sql, params);
  await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
  if (begun) await act(async () => { jest.advanceTimersByTime(1000); });
  await switchOver(reader, true);
  await say('scroll', 71, { progress: 0.5, anchor: { seg: 3, offset: 0 } });
  await act(async () => { jest.advanceTimersByTime(1000); });
  await act(async () => done());
  mockDb.executeSql = executeSql;
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
  await turnTo('next', 72);
  await turnTo('previous', 71);
  expect(told.join()).toContain('"progress":0.5');
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
});

// A save that is on its way: what this returns lets it arrive.
const holdSaves = () => {
  const { executeSql } = mockDb;
  let done = () => {};
  mockDb.executeSql = (sql, params) =>
    sql.includes('INTO progress_entries') ? new Promise(resolve => { done = () => resolve(executeSql(sql, params)); }) : executeSql(sql, params);
  return () => {
    mockDb.executeSql = executeSql;
    return act(async () => done());
  };
};
const slideTo = value => act(async () => tree.root.findByType('Slider').props.onSlidingComplete(value));

// The slider tells no paragraph.
test('nor for one that the slider has chosen before, whose save arrives late', async () => {
  incognito(false);
  const reader = await open();
  await say('webview-ready', 71);
  const arrive = holdSaves();
  await slideTo(0.9);
  await switchOver(reader, true);
  await say('scroll', 71, { progress: 0.5, anchor: { seg: 3, offset: 0 } });
  await arrive();
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
  await turnTo('next', 72);
  await turnTo('previous', 71);
  expect(told.join()).toContain('"progress":0.5');
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
});

// The page is gone before it can tell where that is.
test.each([[false, 0.4], [true, 0.7]])('but for one that the slider has chosen after it, and for the one that another reader saves then (%s)', async (another, progress) => {
  incognito(true);
  const reader = await open();
  await moveIn(71);
  await switchOver(reader, false);
  await slideTo(0.4);
  if (another) await act(async () => new ProgressDAO(await database.open()).set('7', 71, 0.7, null));
  await turnTo('next', 72);
  await turnTo('previous', 71);
  expect(told.join()).toContain(`"progress":${progress}`);
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 71, progress }]);
});

// Each chapter has its own place, not only the one that was left last.
test.each([
  ['in incognito mode', true, true, 0.5],
  ['in incognito mode, which is off since then', true, false, 0.5],
  ['before incognito mode was switched on', false, true, 0.8],
])('a chapter keeps its place where the reader has moved in the next one %s', async (_name, on, now, progress) => {
  incognito(on);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.8)");
  const reader = await open();
  if (on) await moveIn(71);
  await turnTo('next', 72);
  await moveIn(72);
  if (now !== on) await switchOver(reader, now);
  const before = everyTable();
  await turnTo('previous', 71);
  expect(told.join()).toContain(`"progress":${progress}`);
  await turnTo('next', 72);
  expect(told.join()).toContain('"progress":0.5');
  await act(async () => mockQuit());
  await act(async () => tree.unmount());
  expect(everyTable().progress_entries).toEqual(before.progress_entries);
});

test.each([[false], [true]])('a read chapter that was begun anew is at its start after a look into the next one (incognito: %s)', async on => {
  incognito(false);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 72, 1)");
  const reader = await open();
  await turnTo('next', 72);
  expect(told.join()).not.toContain('restorePosition');
  if (on) await switchOver(reader, true);
  await turnTo('next', 73);
  await turnTo('previous', 72);
  expect(told.join()).toContain('tdmGestures');
  expect(told.join()).not.toContain('restorePosition');
  // The list leads to where it was read to. It counts as read all the time.
  await follow(72, 71);
  await follow(71, 72);
  told.length = 0;
  await say('webview-ready', 72);
  expect(told.join()).toContain('"progress":1');
  expect(place()).toMatchObject([{ chapterID: 72, progress: 1 }]);
  // Once somebody has moved there, that is the place.
  await follow(72, 71);
  await turnTo('next', 72);
  await moveIn(72);
  await turnTo('next', 73);
  await turnTo('previous', 72);
  expect(told.join()).toContain('"progress":0.5');
  await act(async () => tree.unmount());
});

test('one read to its end in incognito mode begins at its start where the reader goes on to it with that mode off, not at its older stored place', async () => {
  incognito(true);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 72, 0.3)");
  const reader = await open();
  await follow(71, 72);
  await say('webview-ready', 72);
  await say('scroll', 72, { progress: 1, anchor: { seg: 9, offset: 0 } });
  await follow(72, 71);
  await switchOver(reader, false);
  await turnTo('next', 72);
  expect(told.join()).toContain('tdmGestures');
  expect(told.join()).not.toContain('restorePosition');
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 72, progress: 0.3 }]);
});

test.each([
  ['another reader has read on in it', false, 0.9],
  ['the phone is full and has not stored it', true, 0.5],
])('a chapter that was left opens at its newest place where %s', async (_name, full, progress) => {
  incognito(false);
  const reader = await open();
  await say('webview-ready', 71);
  await say('scroll', 71, { progress: 0.5, anchor: { seg: 3, offset: 0 } });
  // Left at once: this saves the place, or tries to.
  const save = jest.spyOn(ProgressDAO.prototype, 'set');
  if (full) save.mockImplementation(async () => {});
  await turnTo('next', 72);
  expect(save).toHaveBeenCalledWith('7', 71, 0.5, { seg: 3, offset: 0 });
  save.mockRestore();
  if (!full) {
    mockFocused = false;
    await reader.again();
    await act(async () => new ProgressDAO(await database.open()).set('7', 71, 0.9, null));
    mockFocused = true;
    await reader.again();
  }
  await turnTo('previous', 71);
  expect(told.join()).toContain(`"progress":${progress}`);
  await act(async () => tree.unmount());
});

test('a chapter whose end smaller text has brought into the window stays there when the next one does not come', async () => {
  incognito(false);
  mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 72, 0.9)");
  await open();
  await turnTo('next', 72);
  await say('restored', 72);
  await say('scroll', 72, { progress: 1, anchor: { seg: 8, offset: 0 }, moved: false });
  await goOnInVain(72, () => say('swipeEnd', 72, { next: true, distance: 200 }));
  expect(told.join()).toContain('"progress":1');
  await act(async () => tree.unmount());
  expect(place()).toMatchObject([{ chapterID: 72, progress: 1 }]);
});

// A link in the text leads to the page of the work, and "Continue" there opens the chapter in a second reader.
describe('a reader that lies under another one of the same chapter', () => {
  const cover = (reader, covered) => {
    mockFocused = !covered;
    return reader.again();
  };
  const wait = () => act(async () => { jest.advanceTimersByTime(5000); });
  const quit = () => act(async () => mockQuit());
  // What the other one saves.
  const readToTheEnd = chapterID =>
    act(async () => new ProgressDAO(await database.open()).set('7', chapterID, 1, { seg: 9, offset: 0.5 }));
  const END = [{ chapterID: 71, progress: 1, anchor_seg: 9 }];
  afterEach(() => { mockFocused = true; });

  test.each([
    ['', 71],
    // It has another id by then.
    [', also where it was the only chapter when it was opened', -7],
  ])('does not write its older place over the newer one%s', async (_name, id) => {
    incognito(false);
    await store([id]);
    const reader = await open([id]);
    await moveIn(id);
    await cover(reader, true);
    await store([71, 72]);
    await readToTheEnd(71);
    await quit();
    expect(place()).toMatchObject(END);
    // The text is larger now, in a paragraph higher than the window. An iPhone tells so once the page is in front again.
    const larger = () => say('scroll', id, { progress: 0.48, anchor: { seg: 3, offset: 0.02 }, moved: 'text' });
    await larger();
    await wait();
    expect(place()).toMatchObject(END);
    await cover(reader, false);
    await larger();
    await wait();
    await quit();
    expect(place()).toMatchObject(END);
    // Whoever reads on there is at a new place.
    await say('scroll', id, { progress: 0.6, anchor: { seg: 4, offset: 0 } });
    await quit();
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.6, anchor_seg: 4 }]);
    await act(async () => tree.unmount());
  });

  test('still saves the place that was waiting when it was covered, and goes on from there', async () => {
    incognito(false);
    const reader = await open();
    await moveIn(71);
    await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
    await cover(reader, true);
    await wait();
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9, anchor_offset: 0 }]);
    // Nor does another chapter of the work change that.
    await readToTheEnd(72);
    await say('scroll', 71, { progress: 0.88, anchor: { seg: 9, offset: 0.1 }, moved: 'text' });
    await wait();
    expect(place()).toMatchObject([{ chapterID: 72, progress: 1 }, { chapterID: 71, progress: 0.9, anchor_offset: 0.1 }]);
    await act(async () => tree.unmount());
  });

  test.each([
    ['a second later', wait],
    ['as the app goes away', () => act(async () => mockAppState.forEach(listener => listener('background')))],
    ['as it is closed', () => act(async () => tree.unmount())],
  ])('nor with a save that was waiting when the other one saved: %s', async (_name, due) => {
    incognito(false);
    const reader = await open();
    await moveIn(71);
    await cover(reader, true);
    // Both get the larger text, and the one in front is scrolled within that second.
    await say('scroll', 71, { progress: 0.48, anchor: { seg: 3, offset: 0.02 }, moved: 'text' });
    await readToTheEnd(71);
    await due();
    expect(place()).toMatchObject(END);
    await act(async () => tree.unmount());
    expect(place()).toMatchObject(END);
  });

  // The switch stands beside the page that lies over it, where the size of the text can be changed, too.
  test('stores nothing when the text gets larger while incognito mode is on, of which it does not know yet', async () => {
    incognito(false);
    const reader = await open();
    await moveIn(71);
    await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
    await cover(reader, true);
    await say('scroll', 71, { progress: 0.88, anchor: { seg: 9, offset: 0.1 }, moved: 'text' });
    incognito(true);
    await wait();
    // Somebody had moved there just before.
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9, anchor_offset: 0.1 }]);
    const before = everyTable();
    const save = jest.spyOn(ProgressDAO.prototype, 'set');
    for (const offset of [0.2, 0.3]) await say('scroll', 71, { progress: 0.87, anchor: { seg: 9, offset }, moved: 'text' });
    await wait();
    expect(save).not.toHaveBeenCalled();
    expect(everyTable()).toEqual(before);
    incognito(false);
    await say('scroll', 71, { progress: 0.86, anchor: { seg: 9, offset: 0.4 }, moved: 'text' });
    await wait();
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9, anchor_offset: 0.4 }]);
    await act(async () => tree.unmount());
  });

  test('is not one that is in front, whose own save is done late', async () => {
    incognito(false);
    await open();
    const { executeSql } = mockDb;
    let done;
    mockDb.executeSql = (...query) => new Promise(resolve => { done = () => resolve(executeSql(...query)); });
    await moveIn(71);
    mockDb.executeSql = executeSql;
    await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
    await act(async () => done());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
    await quit();
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
    await act(async () => tree.unmount());
  });
});

// Its end was reached in incognito mode, which is off by now, and nobody has moved there again.
describe('the end of a chapter that does not count', () => {
  const goOn = id => say('swipeEnd', id, { next: true, distance: 200 });

  test.each([
    ['a look back by "Previous"', async reader => {
      await turnTo('next', 72);
      await switchOver(reader, false);
      await turnTo('previous', 71);
    }],
    ['a link back to it', async reader => {
      await turnTo('next', 72);
      await switchOver(reader, false);
      await follow(72, 71);
      await say('webview-ready', 71);
    }],
    ['no step at all', reader => switchOver(reader, false)],
  ])('is not stored by going on from there, after %s', async (_name, way) => {
    incognito(true);
    mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.3)");
    const stored = place();
    const reader = await open();
    await say('webview-ready', 71);
    await say('restored', 71);
    await say('scroll', 71, { progress: 1, anchor: { seg: 9, offset: 0 } });
    await way(reader);
    await say('restored', 71);
    await say('scroll', 71, { progress: 1, anchor: { seg: 9, offset: 0 }, moved: false });
    await goOn(71);
    expect(tree.root.findByType(ChapterReader).props.chapterID).toBe(72);
    expect(place()).toEqual(stored);
    // It is, once somebody has moved there.
    await turnTo('previous', 71);
    await say('restored', 71);
    await say('scroll', 71, { progress: 0.99, anchor: { seg: 8, offset: 0 } });
    await goOn(71);
    await act(async () => tree.unmount());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.99, anchor_seg: 8 }]);
  });

  // By a link in the text, and "Continue" on the page of the work.
  test('is not stored over the newer place of another reader of the chapter either', async () => {
    incognito(false);
    const reader = await open();
    await say('webview-ready', 71);
    await say('scroll', 71, { progress: 1, anchor: { seg: 9, offset: 0 } });
    await act(async () => { jest.advanceTimersByTime(5000); });
    mockFocused = false;
    await reader.again();
    await act(async () => new ProgressDAO(await database.open()).set('7', 71, 0.4, { seg: 2, offset: 0 }));
    mockFocused = true;
    await reader.again();
    await goOn(71);
    expect(tree.root.findByType(ChapterReader).props.chapterID).toBe(72);
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.4, anchor_seg: 2 }]);
    await turnTo('previous', 71);
    expect(told.join()).toContain('"progress":0.4');
    await act(async () => tree.unmount());
  });

  // Smaller text has brought all of it into the window since, or its end.
  test.each([
    ['by staying in the last chapter', [71], () => say('fits', 71), 0],
    ['by going on from one that fits', [71, 72], async () => { await say('fits', 71); await goOn(71); }, 0],
    ['by going on from the end that came into sight', [71, 72], async () => {
      await say('scroll', 71, { progress: 1, anchor: { seg: 3, offset: 0 }, moved: false });
      await goOn(71);
    }, null],
  ])('leaves no place from incognito mode behind where the chapter is read %s', async (_name, ids, read, seg) => {
    incognito(true);
    mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.3)");
    const reader = await open(ids);
    await moveIn(71);
    await switchOver(reader, false);
    await read();
    await act(async () => tree.unmount());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 1, anchor_seg: seg }]);
  });
});

// The switch stands beside a page that lies over the reader, and the database takes its time with the settings.
describe('a reader that does not know yet whether incognito mode has been switched', () => {
  const END = { progress: 1, anchor: { seg: 9, offset: 0 } };
  const wait = ms => act(async () => { jest.advanceTimersByTime(ms); });
  const quit = () => act(async () => { await mockQuit(); });
  const cover = async reader => {
    mockFocused = false;
    await reader.again();
  };
  const uncover = async reader => {
    mockFocused = true;
    await reader.again();
  };
  // The settings are read at once, and the answer comes when what this returns is called.
  const holdSettings = () => {
    const { executeSql } = mockDb;
    const answers = [];
    mockDb.executeSql = async (sql, params) => {
      const answer = await executeSql(sql, params);
      if (sql.includes('FROM settings')) await new Promise(resolve => { answers.push(resolve); });
      return answer;
    };
    return () => {
      mockDb.executeSql = executeSql;
      return act(async () => answers.forEach(resolve => resolve()));
    };
  };
  const begin = async (ids, on) => {
    incognito(false);
    const reader = await open(ids);
    await moveIn(71);
    await cover(reader);
    incognito(on);
    const answer = holdSettings();
    await uncover(reader);
    return { reader, answer };
  };
  afterEach(() => { mockFocused = true; });

  const WAYS = {
    'a scroll': () => say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } }),
    'the slider': () => slideTo(0.9),
    'going on from the end': async () => {
      await say('scroll', 71, END);
      await say('swipeEnd', 71, { next: true, distance: 200 });
    },
    'going on from a chapter that fits': async () => {
      await say('fits', 71);
      await say('swipeEnd', 71, { next: true, distance: 200 });
    },
  };
  const KEPT = { 'a scroll': 0.9, 'the slider': 0.9, 'going on from the end': 1, 'going on from a chapter that fits': 1 };

  describe.each(Object.keys(WAYS))('%s', way => {
    test.each([
      ['when the answer comes before the save', async answer => { await answer(); await wait(5000); }],
      ['when it comes after that', async answer => { await wait(5000); await answer(); }],
      ['when the chapter is left at once', async answer => { await act(async () => tree.unmount()); await answer(); }],
      ['when the Mac app is quit', async answer => {
        let quitting;
        await act(async () => { quitting = mockQuit(); });
        await answer();
        await quitting;
      }],
    ])('is stored with the mode off and not with it on: %s', async (_name, then) => {
      for (const on of [true, false]) {
        mockDb.raw.exec('DELETE FROM progress_entries');
        const { answer } = await begin([71, 72, 73], on);
        await WAYS[way]();
        await then(answer);
        expect(place()).toMatchObject([{ chapterID: 71, progress: on ? 0.5 : KEPT[way] }]);
        await wait(5000);
        await act(async () => tree.unmount());
        expect(place()).toMatchObject([{ chapterID: 71, progress: on ? 0.5 : KEPT[way] }]);
      }
    });
  });

  test('nor is such a place stored later, once the mode is off again', async () => {
    const { reader, answer } = await begin([71, 72], true);
    await WAYS['a scroll']();
    // The text gets larger within that second, too.
    await say('scroll', 71, { progress: 0.88, anchor: { seg: 9, offset: 0.1 }, moved: 'text' });
    await answer();
    await wait(5000);
    await switchOver(reader, false);
    await say('scroll', 71, { progress: 0.87, anchor: { seg: 9, offset: 0.2 }, moved: 'text' });
    await wait(5000);
    await quit();
    await act(async () => tree.unmount());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
  });

  test('a place from before that still waits is stored, though another one follows it in the meantime', async () => {
    incognito(false);
    const reader = await open();
    await moveIn(71);
    await say('scroll', 71, { progress: 0.7, anchor: { seg: 5, offset: 0 } });
    await cover(reader);
    incognito(true);
    const answer = holdSettings();
    await uncover(reader);
    await WAYS['a scroll']();
    await answer();
    await wait(5000);
    await act(async () => tree.unmount());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.7 }]);
  });

  test('the last place of a scroll is stored when the app is quit at once, though the one before it still waited when the reader was covered', async () => {
    incognito(false);
    const reader = await open();
    await moveIn(71);
    await say('scroll', 71, { progress: 0.7, anchor: { seg: 7, offset: 0 } });
    await cover(reader);
    await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
    await quit();
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9, anchor_seg: 9 }]);
    await act(async () => tree.unmount());
  });

  test.each([[true, 0], [false, 1]])('the last chapter that fits is not noted as read while the reader is covered and the mode is on (%s)', async (on, times) => {
    incognito(false);
    const reader = await open([71]);
    await say('webview-ready', 71);
    await cover(reader);
    incognito(on);
    await say('fits', 71);
    await quit();
    await act(async () => tree.unmount());
    expect(place()).toHaveLength(times);
  });

  test('and one that is stays read, in larger text again', async () => {
    const { answer } = await begin([71], false);
    await say('fits', 71);
    await answer();
    await say('scroll', 71, { progress: 0.48, anchor: { seg: 3, offset: 0.2 }, moved: 'text' });
    await wait(5000);
    await act(async () => tree.unmount());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 1 }]);
  });

  test.each([[true], [false]])('a letter measured anew under another page is not stored for the app that is quit then (incognito: %s)', async on => {
    incognito(false);
    const reader = await open();
    await moveIn(71);
    await cover(reader);
    incognito(on);
    await say('scroll', 71, { progress: 0.48, anchor: { seg: 3, offset: 0.2 }, moved: 'text' });
    await quit();
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5, anchor_offset: 0 }]);
    await wait(5000);
    await quit();
    await act(async () => tree.unmount());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5, anchor_offset: on ? 0 : 0.2 }]);
  });

  test('nor does one come after the place that another reader of the chapter saves as the app is quit', async () => {
    incognito(false);
    const reader = await open();
    await moveIn(71);
    await cover(reader);
    await say('scroll', 71, { progress: 0.48, anchor: { seg: 3, offset: 0.2 }, moved: 'text' });
    const other = new ProgressDAO(await database.open());
    // Each answer of the database comes by itself: the one about the settings before the one about that place.
    const { executeSql } = mockDb;
    mockDb.executeSql = async (sql, params) => {
      const answer = await executeSql(sql, params);
      if (sql.includes('INTO progress_entries')) for (let i = 0; i < 50; i++) await null;
      return answer;
    };
    await act(async () => { await Promise.all([mockQuit(), other.set('7', 71, 0.9, { seg: 9, offset: 0 })]); });
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
    await act(async () => tree.unmount());
  });

  test('but the one that was waiting when it was covered is stored when the app is quit', async () => {
    incognito(false);
    const reader = await open();
    await moveIn(71);
    await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
    await cover(reader);
    incognito(true);
    await quit();
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
    await act(async () => tree.unmount());
  });
});

// Android stops the app's timers there, and can end it at any moment.
describe('the app goes to the background', () => {
  const away = state => act(async () => {
    mockState = state;
    mockAppState.forEach(listener => listener(state));
  });
  afterEach(() => { mockState = 'active'; });

  test('the place is saved at once, not after the second it waits otherwise', async () => {
    incognito(false);
    await open();
    await moveIn(71);
    await say('scroll', 71, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.5 }]);
    await away('background');
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
    // The page was still moving.
    await say('scroll', 71, { progress: 0.95, anchor: { seg: 10, offset: 0 } });
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.95 }]);
    await act(async () => tree.unmount());
    expect(mockAppState.size).toBe(0);
  });

  test('nothing is saved of a chapter that was only opened, or in incognito mode', async () => {
    mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.8)");
    const before = place();
    for (const on of [false, true]) {
      incognito(on);
      await open();
      await say('webview-ready', 71);
      await say('restored', 71);
      if (on) await say('scroll', 71, { progress: 0.2, anchor: { seg: 2, offset: 0 } });
      await away('inactive');
      await away('background');
      await away('active');
      await act(async () => tree.unmount());
      expect(place()).toEqual(before);
    }
  });
});

describe('a chapter that is open while its work gets a second one', () => {
  test('is read on under its new id', async () => {
    incognito(false);
    await store([-7]);
    await open([-7]);
    await moveIn(-7);
    await store([71, 72]);
    await say('scroll', -7, { progress: 0.9, anchor: { seg: 9, offset: 0 } });
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
    // The Mac app ends with the reader open.
    await act(async () => mockQuit());
    await act(async () => tree.unmount());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.9 }]);
  });

  test('goes to its place when incognito mode is switched off after that', async () => {
    incognito(true);
    await store([-7]);
    mockDb.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', -7, 0.8)");
    const reader = await open([-7]);
    await store([71, 72]);
    await switchOver(reader, false);
    expect(tree.root.findByType('Slider').props.value).toBe(0.8);
    expect(everyTable().last_read).toMatchObject([{ chapterID: 71 }]);
    await act(async () => tree.unmount());
    expect(place()).toMatchObject([{ chapterID: 71, progress: 0.8 }]);
  });
});
