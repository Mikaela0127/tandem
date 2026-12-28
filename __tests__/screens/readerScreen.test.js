// The route of the reader: what stays while the chapters change.
import React from 'react';
import { act, create } from 'react-test-renderer';
import CustomToast from '../../main/components/common/CustomToast';
import { DEFAULTS, patchReaderSettings } from '../../main/reader/readerSettings';
import { ReaderWrapper } from '../../main/screens/readerScreen';
import { navigateToChapter } from '../../main/utils/ChapterNavigationHelpers';
import { themes } from '../../main/utils/themes';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockFocused = true;
const mockAwake = jest.fn();
const mockReadingScreen = jest.fn(() => mockAwake);
const mockNavigationBar = jest.fn();
jest.mock('react-native', () => ({
  AccessibilityInfo: {},
  ActivityIndicator: 'ActivityIndicator',
  Dimensions: { get: () => ({ width: 360, height: 800 }) },
  Platform: { OS: 'android', select: options => options.default },
  StatusBar: 'StatusBar',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('react-native-toast-message', () => ({ __esModule: true, default: 'Toast', BaseToast: 'BaseToast', ErrorToast: 'ErrorToast' }));
jest.mock('react-native-system-navigation-bar', () => ({ setNavigationColor: (...args) => mockNavigationBar(...args) }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => mockFocused }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('../../main/screens/chapterReader', () => 'ChapterReader');
jest.mock('../../main/components/Reader/ReaderChapters', () => 'ReaderChapters');
jest.mock('../../main/components/Reader/ReaderPanel', () => 'ReaderPanel');
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: jest.fn() }));
jest.mock('../../main/downloads/DownloadQueue', () => ({ addToDownloadQueue: jest.fn() }));
let mockJsonSettings = async () => ({});
jest.mock('../../main/storage/jsonSettings', () => ({
  getJsonSettings: () => mockJsonSettings(),
  updateJsonSettings: async () => {},
}));
jest.mock('../../main/utils/ChapterNavigationHelpers', () => ({
  navigateToChapter: jest.fn(),
  navigateToNextChapter: jest.fn(async ({ onChapterChange }) => {
    onChapterChange({ workId: '7', chapterIndex: 1, chapterId: 2, chapterTitle: 'Two', htmlContent: '<p>Two</p>' });
  }),
  navigateToPreviousChapter: jest.fn(),
}));
jest.mock('../../main/utils/readerPanels', () => ({
  useReaderPanels: () => ({ left: { where: 'away' }, right: { where: 'away' }, toggle: () => {}, close: () => {} }),
}));
jest.mock('../../main/utils/readingScreen', () => ({ useReadingScreen: (...args) => mockReadingScreen(...args) }));

let tree;
// The page that is opened lies over the reader at once.
const navigation = { push: jest.fn(() => { mockFocused = false; }), goBack: jest.fn(), isFocused: () => mockFocused };
const params = {
  initialChapterData: {
    workId: '7',
    workTitle: 'Work',
    chapterIndex: 0,
    chapterId: 1,
    chapterTitle: 'One',
    htmlContent: '<p>One</p>',
    hasNextChapter: true,
  },
  currentTheme: themes.light,
  chapterList: [{ id: 1, title: 'One' }, { id: 2, title: 'Two' }],
  jsonSettings: {},
  libraryDAO: { updateReadIndex: jest.fn(), isInLibrary: async () => false },
};
// The toasts belong to the app, above all its pages.
const draw = () => (
  <>
    <ReaderWrapper route={{ params }} navigation={navigation} />
    <CustomToast currentTheme={themes.light} />
  </>
);
const open = () => act(async () => { tree = create(draw()); });
const again = () => act(async () => tree.update(draw()));
const chapter = () => tree.root.findByType('ChapterReader').props;
const colours = () => mockNavigationBar.mock.calls.map(([colour]) => colour);
const toast = () => tree.root.findByType('Toast').props.config.success({}).props.style.backgroundColor;

beforeEach(() => {
  mockFocused = true;
  jest.clearAllMocks();
  act(() => { patchReaderSettings(DEFAULTS); });
});
afterEach(() => act(() => tree.unmount()));

describe('the screen', () => {
  test('stays on while the route is in front, if the reader has not switched that off', async () => {
    await open();
    expect(mockReadingScreen).toHaveBeenLastCalledWith(true, true);
    act(() => { patchReaderSettings({ keepOn: false }); });
    expect(mockReadingScreen).toHaveBeenLastCalledWith(true, false);
    mockFocused = false;
    await again();
    expect(mockReadingScreen).toHaveBeenLastCalledWith(false, false);
  });

  test('hears of every touch anywhere in the reader, and of every scroll', async () => {
    await open();
    tree.root.findByType('SafeAreaView').props.onTouchStartCapture();
    expect(mockAwake).toHaveBeenCalledTimes(1);
    chapter().onProgressUpdate(0.5);
    expect(mockAwake).toHaveBeenCalledTimes(2);
  });

  test('is not given up between two chapters', async () => {
    await open();
    await act(async () => chapter().onNextChapter());
    expect(chapter()).toMatchObject({ chapterID: 2, workTitle: 'Work' });
    expect(mockReadingScreen.mock.calls.every(([focused, keepOn]) => focused && keepOn)).toBe(true);
  });
});

describe('the next chapter', () => {
  const ahead = async () => ({ downloadWhileReading: 1 });
  const fails = async () => { throw new Error('disk'); };
  const texts = () => tree.root.findAllByType('Text').map(({ props }) => String(props.children));
  afterEach(() => {
    mockJsonSettings = async () => ({});
    params.settingsDAO = undefined;
    params.libraryDAO.isInLibrary = async () => false;
    params.chapterList = params.chapterList.slice(0, 2);
  });

  // Null: the settings cannot be read, and incognito mode can be on.
  test.each([[false, 1], [true, 0], [null, 0]])('has the one after it downloaded only where incognito mode is off (%s)', async (isIncognitoMode, times) => {
    const { addToDownloadQueue } = require('../../main/downloads/DownloadQueue');
    params.chapterList = [...params.chapterList, { id: 3, title: 'Three' }];
    params.libraryDAO.isInLibrary = async () => true;
    params.settingsDAO = { getSettings: async () => ({ isIncognitoMode }) };
    mockJsonSettings = ahead;
    await open();
    await act(async () => chapter().onNextChapter());
    expect(addToDownloadQueue).toHaveBeenCalledTimes(times);
  });

  test.each([
    ['the settings of the app', () => { mockJsonSettings = fails; }],
    ['those of the reader', () => { params.settingsDAO = { getSettings: fails }; }],
    ['the library', () => { params.libraryDAO.isInLibrary = fails; }],
  ])('stays open when %s cannot be read for the download ahead', async (_name, breaks) => {
    mockJsonSettings = ahead;
    params.settingsDAO = { getSettings: async () => ({}) };
    breaks();
    await open();
    await act(async () => chapter().onNextChapter());
    expect(chapter()).toMatchObject({ chapterID: 2 });
  });

  test('that does not come leads to the error page, and nothing is downloaded ahead', async () => {
    const { navigateToNextChapter } = require('../../main/utils/ChapterNavigationHelpers');
    navigateToNextChapter.mockRejectedValueOnce(new Error('Network Error'));
    mockJsonSettings = jest.fn(ahead);
    await open();
    await act(async () => chapter().onNextChapter());
    expect(tree.root.findAllByType('ChapterReader')).toEqual([]);
    expect(texts()).toContain('screen_work_toast_failed_to_load_chapter');
    expect(mockJsonSettings).not.toHaveBeenCalled();
  });
});

describe('a link in the chapter', () => {
  const AO3 = 'https://archiveofourown.org';
  // Whether the reader has seen to it: if not, it is for the browser.
  const tap = async path => {
    let done;
    await act(async () => { done = chapter().openInApp(`${AO3}${path}`); });
    return done;
  };
  // A chapter that comes when it is told to.
  const slowly = () => {
    let arrive;
    navigateToChapter.mockImplementationOnce(({ onChapterChange, index }) => new Promise(resolve => {
      arrive = () => {
        onChapterChange({ workId: '7', chapterIndex: index, chapterId: 2, chapterTitle: 'Two' });
        resolve();
      };
    }));
    return () => act(async () => arrive());
  };
  const DAOS = {
    settingsDAO: { getSettings: async () => ({}) }, historyDAO: {}, progressDAO: {}, chapterDAO: {}, kudoHistoryDAO: {}, workDAO: {},
  };
  beforeEach(() => Object.assign(params, DAOS));
  afterEach(() => Object.keys(DAOS).forEach(name => delete params[name]));

  test('to another work, its chapter or a person opens the page of it, which has what it needs', async () => {
    await open();
    const taps = async path => {
      navigation.push.mockClear();
      expect(await tap(path)).toBe(true);
      expect(navigation.push).toHaveBeenCalledTimes(1);
      const [name, given] = navigation.push.mock.calls[0];
      expect(given).toMatchObject({ ...DAOS, libraryDAO: params.libraryDAO, currentTheme: themes.light });
      // Back in the text.
      mockFocused = true;
      return [name, given];
    };
    const [work, opened] = await taps('/works/9');
    expect([work, opened.workId, opened.url]).toEqual(['Work', '9', undefined]);
    // The page of the work reads the chapter out of the address, as out of one from outside.
    const [, chapterOf] = await taps('/works/9/chapters/42?view_adult=true');
    expect(chapterOf).toMatchObject({ workId: '9', url: expect.stringContaining('/works/9/chapters/42') });
    // The work that is being read.
    expect((await taps('/works/7'))[1]).toMatchObject({ workId: '7' });
    // One of its chapters that came after the list was made.
    expect((await taps('/works/7/chapters/42'))[1]).toMatchObject({ workId: '7', url: expect.stringContaining('/chapters/42') });
    const [user, profile] = await taps('/users/nightferry');
    expect([user, profile.username]).toEqual(['User', 'nightferry']);
    profile.onBack();
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(navigateToChapter).not.toHaveBeenCalled();
  });

  test.each(['/works/7/chapters/2', '/chapters/2', '/chapters/2#workskin'])('%s opens that chapter of the work', async path => {
    await open();
    expect(await tap(path)).toBe(true);
    expect(navigateToChapter).toHaveBeenCalledWith(expect.objectContaining({ workId: '7', index: 1 }));
    expect(navigation.push).not.toHaveBeenCalled();
  });

  test('to the open chapter leaves everything as it is', async () => {
    await open();
    expect(await tap('/works/7/chapters/1')).toBe(true);
    expect(navigateToChapter).not.toHaveBeenCalled();
    expect(navigation.push).not.toHaveBeenCalled();
    expect(chapter().chapterID).toBe(1);
  });

  // Only AO3 knows the work of a chapter that is not in the list, and only the browser goes to a place in the open one.
  test.each([
    '/chapters/42', '/works/7/chapters/1#note3', '/chapters/1?view_adult=true#note3', '/series/77', '/chapters/2#work_endnotes',
    '/works/9/comments',
  ])('%s is for the browser', async path => {
    await open();
    expect(await tap(path)).toBe(false);
    expect(navigateToChapter).not.toHaveBeenCalled();
    expect(navigation.push).not.toHaveBeenCalled();
  });

  test('that is hit while a chapter is on its way opens nothing more', async () => {
    const arrive = slowly();
    await open();
    // Both come from the page before the reader has drawn anything new.
    await act(async () => {
      const { openInApp } = chapter();
      expect(openInApp(`${AO3}/works/7/chapters/2`)).toBe(true);
      expect(openInApp(`${AO3}/works/7/chapters/2`)).toBe(true);
      expect(openInApp(`${AO3}/works/9`)).toBe(true);
      expect(openInApp(`${AO3}/series/77`)).toBe(true);
    });
    expect(navigateToChapter).toHaveBeenCalledTimes(1);
    expect(navigation.push).not.toHaveBeenCalled();
    await arrive();
    expect(chapter()).toMatchObject({ chapterID: 2, workTitle: 'Work' });
    // Then the next one does again.
    expect(await tap('/works/9')).toBe(true);
    expect(navigation.push).toHaveBeenCalledTimes(1);
  });

  test('to a chapter that does not come leads to the error page, and from there back to the text', async () => {
    navigateToChapter.mockRejectedValueOnce(new Error('Network Error'));
    await open();
    await tap('/works/7/chapters/2');
    expect(tree.root.findAllByType('ChapterReader')).toEqual([]);
    await act(async () => tree.root.findByType('TouchableOpacity').props.onPress());
    expect(chapter().chapterID).toBe(1);
    expect(await tap('/works/9')).toBe(true);
    expect(navigation.push).toHaveBeenCalledTimes(1);
  });
});

describe('a paper', () => {
  test('colours the bars of the system and the toasts, which are the app’s again when the reader is left', async () => {
    await open();
    // The app's own colours: nothing to do.
    expect(colours()).toEqual([]);
    expect(tree.root.findByType('StatusBar').props.barStyle).toBe('dark-content');
    expect(toast()).toBe(themes.light.cardBackground);
    act(() => { patchReaderSettings({ paperLight: 'black' }); });
    expect(colours()).toEqual(['#000000']);
    expect(tree.root.findByType('StatusBar').props.barStyle).toBe('light-content');
    expect(toast()).toBe(themes.black.cardBackground);
    expect(chapter()).toMatchObject({ currentTheme: { name: 'black', backgroundColor: '#000000' }, appTheme: themes.light });
    mockFocused = false;
    await again();
    expect(colours()).toEqual(['#000000', themes.light.backgroundColor]);
    expect(tree.root.findAllByType('StatusBar')).toHaveLength(0);
    expect(toast()).toBe(themes.light.cardBackground);
  });
});
