// "Save as file" on the page of a work, from the list of formats to the message at the end.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Platform } from 'react-native';
import Toast from 'react-native-toast-message';
import ChapterInfoScreen from '../../main/screens/workScreen';
import { exportWork } from '../../main/web/download/exportWork';
import { saveAs } from '../../main/utils/saveAs';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Dimensions: { get: () => ({ width: 390, height: 844 }) },
  FlatList: 'FlatList',
  PixelRatio: { getFontScale: () => 1 },
  Platform: { OS: 'ios', select: options => options.ios },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => {
  const t = (key, values) => (values?.filename ? `${key}: ${values.filename}` : key);
  return { useTranslation: () => ({ t }) };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('@react-navigation/native', () => {
  const navigation = { addListener: () => () => {}, isFocused: () => true };
  return { useFocusEffect: effect => require('react').useEffect(effect, [effect]), useNavigation: () => navigation };
});
jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/FourSquare', () => 'FourSquare');
jest.mock('../../main/components/common/Popover', () => 'Popover');
jest.mock('../../main/components/Library/BookDetailsModal', () => 'BookDetailsModal');
jest.mock('../../main/components/WorkScreen/CategorySelectionModal', () => 'CategorySelectionModal');
jest.mock('../../main/components/WorkScreen/DescriptionComponent', () => ({ WorkDescription: 'WorkDescription' }));
jest.mock('../../main/components/WorkScreen/WorkDetails', () => ({
  __esModule: true,
  default: 'WorkDetails',
  useDetailTranslations: () => new Map(),
}));
jest.mock('../../main/components/WorkScreen/confirmRemoval', () => ({}));
jest.mock('../../main/components/WorkScreen/useChapterTitle', () => ({ resultsRevision: () => '' }));
jest.mock('../../main/downloads/DownloadManager', () => ({}));
jest.mock('../../main/downloads/DownloadQueue', () => ({}));
jest.mock('../../main/downloads/Downloader', () => ({}));
jest.mock('../../main/screens/translation/WholeWorkPanel', () => {
  const state = { reload: () => {}, translated: new Set() };
  return { WholeWorkDialog: 'WholeWorkDialog', WholeWorkStrip: 'WholeWorkStrip', useWholeWork: () => state };
});
jest.mock('../../main/screens/translation/resultTranslation', () => ({
  showsResult: () => false,
  useResultTranslation: () => ({ madeBy: [] }),
  workLanguage: () => 'en',
}));
jest.mock('../../main/storage/categories', () => ({ DEFAULT_CATEGORY: 'Default', loadCategories: async () => ['Default'] }));
jest.mock('../../main/storage/dao/ProgressDAO', () => ({ onChapterOpened: () => () => {}, onProgressSaved: () => () => {} }));
jest.mock('../../main/storage/dao/WorkDAO', () => ({}));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}) }));
jest.mock('../../main/translation/chapterName', () => ({}));
jest.mock('../../main/translation/configStore', () => ({ loadTranslationSettings: async () => ({}) }));
jest.mock('../../main/translation/readerPrefs', () => ({ loadReaderPrefs: async () => ({}) }));
jest.mock('../../main/utils/dialogInsets', () => ({ useDialogInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../main/utils/inAppBrowser', () => ({}));
jest.mock('../../main/utils/saveAs', () => ({ saveAs: jest.fn() }));
jest.mock('../../main/utils/shell', () => ({ useContentWidth: () => 390 }));
jest.mock('../../main/utils/wideLayout', () => ({ PAGE_PADDING: 16, useWideLayout: () => ({ workDetails: 0 }) }));
jest.mock('../../main/web/download/exportWork', () => ({ exportWork: jest.fn() }));
jest.mock('../../main/web/other/bookmarks', () => ({}));
jest.mock('../../main/web/other/bookmarkVisibility', () => ({}));
jest.mock('../../main/web/other/kudoRequest', () => jest.fn());
jest.mock('../../main/web/other/markedLater', () => ({}));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn(), showPauseNotice: jest.fn() }));
jest.mock('../../main/web/worksScreen/fetchChapter', () => ({}));
jest.mock('../../main/web/worksScreen/fetchWork', () => ({
  fetchWorkFromWorkID: async () => ({ title: 'A Title', chapters: [] }),
}));

const TYPE = 'application/epub+zip';
const FILE = { filename: 'A Title.epub', path: '/caches/A Title.epub', saveAsType: TYPE };
const DONE = 'screen_work_toast_download_complete';
let tree;

const button = label =>
  tree.root.findAllByType('TouchableOpacity').find(b => b.findAllByProps({ children: label }).length);
const formats = () =>
  tree.root.findAllByType('Modal').find(m => m.findAllByProps({ children: 'screen_work_save_as_file' }).length);
const choose = async format => {
  act(() => button('screen_work_native_download').props.onPress());
  expect(formats().props.visible).toBe(true);
  // Not awaited: it lasts until the reader has closed the dialog.
  await act(async () => {
    button(format).props.onPress();
  });
};
const formatsHaveClosed = () => act(async () => formats().props.onDismiss());

beforeEach(async () => {
  jest.clearAllMocks();
  exportWork.mockResolvedValue(FILE);
  const params = {
    workId: '7',
    currentTheme: {},
    libraryDAO: { isInLibrary: async () => false },
    progressDAO: { getProgressList: async () => [], getReadOrder: async () => [] },
  };
  await act(async () => {
    tree = create(<ChapterInfoScreen route={{ params }} />);
  });
});
afterEach(() => {
  act(() => tree.unmount());
  Platform.OS = 'ios';
});

test('on iOS the reader chooses the place, once the list of formats is gone', async () => {
  let save;
  saveAs.mockReturnValue(new Promise(resolve => { save = resolve; }));
  await choose('EPUB');
  // iOS opens no dialog over one that is closing.
  expect(formats().props.visible).toBe(false);
  expect(saveAs).not.toHaveBeenCalled();
  await formatsHaveClosed();
  expect(saveAs.mock.calls).toEqual([[FILE.path, TYPE]]);
  expect(Toast.show).not.toHaveBeenCalled();
  await act(async () => save(true));
  // The usual second line names the Downloads folder.
  expect(Toast.show.mock.calls).toEqual([[{ type: 'success', text1: DONE }]]);
});

test('closing the dialog without saving says nothing, and the next try works', async () => {
  saveAs.mockResolvedValue(false);
  await choose('EPUB');
  await formatsHaveClosed();
  expect(saveAs).toHaveBeenCalledTimes(1);
  expect(Toast.show).not.toHaveBeenCalled();
  await choose('PDF');
  await formatsHaveClosed();
  expect(saveAs).toHaveBeenCalledTimes(2);
});

// A tap on a notification closes the page, also from under the list.
describe('a page that goes meanwhile', () => {
  const leave = () => act(async () => tree.update(null));

  test('while the list closes: the reader is asked all the same', async () => {
    saveAs.mockResolvedValue(true);
    await choose('EPUB');
    await leave();
    expect(saveAs.mock.calls).toEqual([[FILE.path, TYPE]]);
  });

  test('while the file is fetched: likewise, once it is there', async () => {
    let fetched;
    exportWork.mockReturnValue(new Promise(resolve => { fetched = resolve; }));
    saveAs.mockResolvedValue(true);
    await choose('EPUB');
    await leave();
    expect(saveAs).not.toHaveBeenCalled();
    await act(async () => fetched(FILE));
    expect(saveAs.mock.calls).toEqual([[FILE.path, TYPE]]);
  });
});

test('a file that cannot be saved is a failure', async () => {
  saveAs.mockRejectedValue(new Error('No space'));
  await choose('EPUB');
  await formatsHaveClosed();
  expect(Toast.show.mock.calls).toEqual([
    [{ type: 'error', text1: 'screen_work_toast_download_failed', text2: 'translation_advice_unknown\nNo space' }],
  ]);
});

test('without a connection the message says so in the language of the app', async () => {
  exportWork.mockRejectedValue(new Error('Unable to resolve host "archiveofourown.org": No address associated with hostname'));
  await choose('EPUB');
  expect(Toast.show.mock.calls).toEqual([
    [{ type: 'error', text1: 'screen_work_toast_download_failed', text2: 'ao3_no_answer' }],
  ]);
});

// Android says nothing of a list that has closed.
test('on Android 10 and older the reader chooses the place, too', async () => {
  Platform.OS = 'android';
  saveAs.mockResolvedValue(true);
  await choose('EPUB');
  expect(formats().props.visible).toBe(false);
  expect(saveAs.mock.calls).toEqual([[FILE.path, TYPE]]);
  expect(Toast.show.mock.calls).toEqual([[{ type: 'success', text1: DONE }]]);
});

test('on Android the file is in Downloads, and the message says so', async () => {
  Platform.OS = 'android';
  exportWork.mockResolvedValue({ ...FILE, saveAsType: undefined });
  await choose('EPUB');
  expect(saveAs).not.toHaveBeenCalled();
  expect(formats().props.visible).toBe(false);
  expect(Toast.show.mock.calls).toEqual([
    [{ type: 'success', text1: DONE, text2: `screen_work_toast_download_complete_sub: ${FILE.filename}` }],
  ]);
});
