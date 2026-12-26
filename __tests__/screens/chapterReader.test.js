// Where the reader is in a chapter: what is saved of it, and what of it when the Mac app ends.
import React from 'react';
import { act, create } from 'react-test-renderer';
import ChapterReader from '../../main/screens/chapterReader';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockQuit;
jest.mock('react-native', () => ({
  Animated: { Value: class {}, View: 'Animated.View', timing: () => ({ start: () => {} }) },
  Linking: {},
  Platform: { OS: 'ios', isPad: true, isMacCatalyst: true, select: options => options.ios },
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: styles => styles, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: 'GestureHandlerRootView' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle' }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => {
  const t = key => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true, useNavigation: () => ({ goBack: () => {} }) }));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/AccessibleSlider', () => 'Slider');
jest.mock('../../main/components/Reader/commentsScreen', () => ({ CommentsScreen: 'CommentsScreen' }));
jest.mock('../../main/components/Reader/ReaderPanel', () => ({ __esModule: true, default: 'ReaderPanel', PanelHeader: 'PanelHeader' }));
jest.mock('../../main/screens/translation/useChapterTranslation', () => ({
  useChapterTranslation: () => ({ onMessage: () => false, onPageReady: () => {}, script: '', keys: [] }),
}));
jest.mock('../../main/reader/wordRules', () => ({ applyWordReplaceRules: async html => html }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({ allowSelectingText: true }) }));
jest.mock('../../main/utils/accessibility', () => ({ hiddenFromScreenReader: () => ({}), useScreenReader: () => false }));
jest.mock('../../main/utils/inAppBrowser', () => ({}));
jest.mock('../../main/utils/keyCommands', () => ({ useKeyCommands: () => {} }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('../../main/utils/beforeQuit', () => ({ useBeforeQuit: save => { mockQuit = save; } }));

const HALF = { progress: 0.5, anchor: { seg: 12, offset: 0.25 } };
const PANEL = { what: null, where: 'closed', width: 280 };
const PANELS = { left: PANEL, right: PANEL, toggle: () => {}, close: () => {} };

let tree;
let dao;
const history = { getLatestEntry: async () => null, add: jest.fn(async () => {}) };
const library = { updateReadIndex: jest.fn(async () => {}) };
// The chapter `chapterID`, whose place in the library is `read`: a place, or an error.
const open = async (read, { chapterID = 1, isIncognitoMode = false } = {}) => {
  dao = {
    getPosition: jest.fn(async () => {
      if (read instanceof Error) throw read;
      return read;
    }),
    set: jest.fn(async () => {}),
    setLastRead: jest.fn(async () => {}),
  };
  const page = id => (
    <ChapterReader
      currentTheme={{ name: 'light' }}
      workId="7"
      chapterID={id}
      currentChapterIndex={id - 1}
      totalChapters={3}
      hasNextChapter
      htmlContent="<p>One</p>"
      progressDAO={dao}
      historyDAO={history}
      libraryDAO={library}
      settingsDAO={SETTINGS[isIncognitoMode]}
      panels={PANELS}
    />
  );
  await act(async () => { tree = create(page(chapterID)); });
  return { turnTo: id => act(async () => tree.update(page(id))) };
};
const SETTINGS = {
  true: { getSettings: async () => ({ isIncognitoMode: true, fontSize: 1 }) },
  false: { getSettings: async () => ({ isIncognitoMode: false, fontSize: 1 }) },
  unknown: { getSettings: async () => { throw new Error('no database'); } },
};
// What the page of a chapter says.
const say = (type, { chapterID = 1, ...data } = {}) =>
  act(async () => {
    tree.root.findByType('WebView').props.onMessage({
      nativeEvent: { data: JSON.stringify({ type, key: `7:${chapterID}`, ...data }) },
    });
  });
const restored = async chapterID => {
  await say('webview-ready', { chapterID });
  await say('restored', { chapterID });
};
const NOTHING = { progress: 0, anchor: null };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
  console.log.mockRestore();
  console.error.mockRestore();
});

test('a place is saved a second after the reader has come there', async () => {
  await open(NOTHING);
  await say('webview-ready');
  await say('scroll', HALF);
  expect(dao.set).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(dao.set.mock.calls).toEqual([['7', 1, HALF.progress, HALF.anchor]]);
});

describe('a chapter that is opened', () => {
  test('is the one to go on in, without being moved in', async () => {
    const { turnTo } = await open(HALF);
    expect(dao.setLastRead.mock.calls).toEqual([['7', 1]]);
    await turnTo(2);
    expect(dao.setLastRead.mock.calls).toEqual([['7', 1], ['7', 2]]);
    expect(dao.set).not.toHaveBeenCalled();
  });

  test('brings its work to the front of the library, by the last reading', async () => {
    await open(HALF);
    expect(library.updateReadIndex.mock.calls).toEqual([['7']]);
  });

  test('stands in the history', async () => {
    await open(NOTHING, { chapterID: 2 });
    expect(history.add.mock.calls).toEqual([[expect.objectContaining({ workId: '7', chapter: 1, chapterEnd: 1 })]]);
  });

  test('leaves no trace in incognito mode', async () => {
    const { turnTo } = await open(HALF, { isIncognitoMode: true });
    await turnTo(2);
    expect(history.add).not.toHaveBeenCalled();
    expect(library.updateReadIndex).not.toHaveBeenCalled();
    expect(dao.setLastRead).not.toHaveBeenCalled();
    // Nor does it start where the work was left.
    expect(dao.getPosition).not.toHaveBeenCalled();
  });

  test('is read as always when the settings cannot be', async () => {
    await open(HALF, { isIncognitoMode: 'unknown' });
    expect(dao.getPosition).toHaveBeenCalledTimes(1);
    expect(dao.setLastRead.mock.calls).toEqual([['7', 1]]);
    expect(library.updateReadIndex.mock.calls).toEqual([['7']]);
  });
});

describe('at the end of the Mac app', () => {
  test('the place is saved without that second', async () => {
    await open(NOTHING);
    await say('webview-ready');
    await say('scroll', HALF);
    await mockQuit();
    expect(dao.set.mock.calls).toEqual([['7', 1, HALF.progress, HALF.anchor]]);
  });

  test('the end waits also for a save that has begun, and makes up for one that failed', async () => {
    await open(NOTHING);
    await say('webview-ready');
    await say('scroll', HALF);
    dao.set.mockReturnValueOnce(new Promise(() => {})); // Never done, as far as anyone knows.
    await act(async () => { jest.advanceTimersByTime(1000); });
    let done;
    dao.set.mockReturnValueOnce(new Promise(resolve => { done = resolve; }));
    let ended = false;
    const end = mockQuit().then(() => { ended = true; });
    await Promise.resolve();
    expect(dao.set).toHaveBeenCalledTimes(2);
    expect(dao.set).toHaveBeenLastCalledWith('7', 1, HALF.progress, HALF.anchor);
    expect(ended).toBe(false);
    done();
    await end;
  });

  test('a place chosen with the slider is saved, without the paragraph of the old one', async () => {
    await open(HALF);
    await restored();
    await act(async () => tree.root.findByType('Slider').props.onSlidingComplete(0.75));
    dao.set.mockClear();
    await mockQuit();
    expect(dao.set.mock.calls).toEqual([['7', 1, 0.75, null]]);
  });

  test.each([
    ['whose place is known', HALF],
    ['read for the first time', NOTHING],
    ['whose place could not be read', new Error('no database')],
  ])('nothing is written of a chapter %s while the reader has not moved', async (_name, read) => {
    await open(read);
    await mockQuit();
    await restored();
    await mockQuit();
    expect(dao.set).not.toHaveBeenCalled();
  });

  test('nothing is written of the next chapter, nor of one come back to, before the reader moves there', async () => {
    const { turnTo } = await open(HALF);
    await restored();
    await say('scroll', { progress: 0.6, anchor: null });
    for (const chapterID of [2, 1]) {
      await turnTo(chapterID);
      dao.set.mockClear();
      await mockQuit();
      await restored(chapterID);
      await mockQuit();
      expect(dao.set).not.toHaveBeenCalled();
    }
    await say('scroll', { progress: 0.7, anchor: null });
    await mockQuit();
    expect(dao.set.mock.calls).toEqual([['7', 1, 0.7, null]]);
  });

  test('nothing is written in incognito mode', async () => {
    await open(NOTHING, { isIncognitoMode: true });
    await say('webview-ready');
    await say('scroll', HALF);
    await act(async () => tree.root.findByType('Slider').props.onSlidingComplete(0.75));
    await mockQuit();
    expect(dao.set).not.toHaveBeenCalled();
  });
});
