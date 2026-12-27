// The route of the reader: what stays while the chapters change.
import React from 'react';
import { act, create } from 'react-test-renderer';
import CustomToast from '../../main/components/common/CustomToast';
import { DEFAULTS, patchReaderSettings } from '../../main/reader/readerSettings';
import { ReaderWrapper } from '../../main/screens/readerScreen';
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
    <ReaderWrapper route={{ params }} />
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
