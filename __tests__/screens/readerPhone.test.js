// The whole reader on a phone, with the store, the sheets and the pages that the app has: what is
// chosen reaches the open page, what stands around it, and the next chapter.
import React from 'react';
import { Platform } from 'react-native';
import Toast from 'react-native-toast-message';
import { act, create } from 'react-test-renderer';
import { DEFAULTS, loadReaderSettings, patchReaderSettings } from '../../main/reader/readerSettings';
import { ReaderWrapper } from '../../main/screens/readerScreen';
import { themes } from '../../main/utils/themes';
import { RateLimitedError } from '../../main/web/ao3Pace';
import { noticeUnlessShown } from '../../main/web/pauseNotice';
import { createCompleteHtml } from '../../main/web/worksScreen/fetchChapter';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockInjected = [];
const mockNavigationBar = [];
const mockDialogs = [];
const mockFocused = [];
const mockAppState = new Set();
let mockInFront = true;
let mockBack = [];
let mockScreenReader = false;
jest.mock('react-native', () => ({
  AccessibilityInfo: {
    addEventListener: () => ({ remove: () => {} }),
    announceForAccessibility: () => {},
    isScreenReaderEnabled: async () => mockScreenReader,
    sendAccessibilityEvent: ({ props }) => mockFocused.push(props.accessibilityLabel ?? props.children),
  },
  ActivityIndicator: 'ActivityIndicator',
  Animated: { Value: class {}, View: 'Animated.View', timing: () => ({ start: () => {} }) },
  AppState: {
    addEventListener: (event, listener) => {
      if (event === 'change') mockAppState.add(listener);
      return { remove: () => mockAppState.delete(listener) };
    },
  },
  BackHandler: {
    addEventListener: (_name, listener) => {
      mockBack.push(listener);
      return { remove: () => mockBack.splice(mockBack.indexOf(listener), 1) };
    },
  },
  Dimensions: { get: () => ({ width: 360, height: 800 }), addEventListener: () => ({ remove: () => {} }) },
  Linking: {},
  NativeModules: {
    ReadingScreen: {
      look: async () => ({ light: 0.5, darkest: 0.02 }),
      set: () => {},
      dressDialog: light => mockDialogs.push(light),
    },
  },
  PixelRatio: { getFontScale: () => 1 },
  Platform: { OS: 'android', Version: 36, select: options => options.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: styles => styles, flatten: style => Object.assign({}, ...[style].flat(9)), hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  useWindowDimensions: () => ({ width: 360, height: 800 }),
  View: 'View',
}));
jest.mock('react-native-webview', () => {
  const { useImperativeHandle } = jest.requireActual('react');
  const Page = 'Page';
  return {
    WebView: ({ ref, ...props }) => {
      useImperativeHandle(ref, () => ({ injectJavaScript: js => mockInjected.push(js) }), []);
      return <Page {...props} />;
    },
  };
});
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: 'GestureHandlerRootView' }));
jest.mock('react-native-reanimated', () => {
  const animation = { duration: () => animation };
  return { __esModule: true, default: { View: 'View' }, FadeInDown: animation, FadeOutDown: animation };
});
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle', Path: 'Path' }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-native-system-navigation-bar', () => ({ setNavigationColor: colour => mockNavigationBar.push(colour) }));
jest.mock('react-native-toast-message', () => ({ __esModule: true, default: { show: () => {} } }));
jest.mock('react-native-fs', () => ({ DocumentDirectoryPath: '/d', CachesDirectoryPath: '/c' }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, mergeItem: async () => {} }));
jest.mock('@react-native-community/slider', () => 'Slider');
jest.mock('@react-native-documents/picker', () => ({}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => mockInFront, useNavigation: () => ({ goBack: () => {} }) }));
jest.mock('react-i18next', () => {
  const t = key => key;
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/Segmented', () => 'Segmented');
jest.mock('../../main/components/Reader/commentsScreen', () => ({ CommentsScreen: 'CommentsScreen' }));
jest.mock('../../main/components/Reader/GestureIndicator', () => () => null);
jest.mock('../../main/components/Reader/ReaderChapters', () => 'ReaderChapters');
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: () => {} }));
jest.mock('../../main/downloads/DownloadQueue', () => ({ addToDownloadQueue: () => {} }));
jest.mock('../../main/downloads/Downloader', () => ({
  getDownloaded: async () => ['<div class="userstuff"><p>Two</p></div>', ''],
  isDownloaded: async () => true,
}));
jest.mock('../../main/reader/wordRules', () => ({ applyWordReplaceRules: async html => html }));
let mockTranslated;
jest.mock('../../main/screens/translation/useChapterTranslation', () => ({
  useChapterTranslation: chapter => {
    mockTranslated = chapter;
    return { onMessage: () => false, onPageReady: () => {}, script: '', keys: [] };
  },
}));
jest.mock('../../main/utils/beforeQuit', () => ({ useBeforeQuit: () => {} }));
const mockOpen = jest.fn(async () => {});
jest.mock('../../main/utils/inAppBrowser', () => ({ __esModule: true, default: { open: url => mockOpen(url) } }));
jest.mock('../../main/utils/keyCommands', () => ({ useKeyCommands: () => {}, useEscape: () => {} }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn() }));
jest.mock('../../main/web/requestManager', () => () => {});
jest.mock('../../main/web/other/kudoRequest', () => jest.fn());

const params = {
  chapterList: [{ id: 1, title: 'One' }, { id: 2, title: 'Two' }],
  jsonSettings: {},
  settingsDAO: { getSettings: async () => ({ isIncognitoMode: false }) },
  progressDAO: {
    getPosition: async () => ({ progress: 0, anchor: null }),
    getProgressList: async () => [],
    set: async () => {},
    setLastRead: async () => {},
  },
  libraryDAO: { updateReadIndex: () => {}, isInLibrary: async () => false },
  historyDAO: { getLatestEntry: async () => null, add: async () => {} },
};
let tree;
let chapter;
// The page that is opened lies over the reader at once.
const mockPush = jest.fn(() => { mockInFront = false; });
const navigation = { push: mockPush, goBack: () => {}, isFocused: () => mockInFront };
const wear = appTheme => {
  const reader = (
    <ReaderWrapper route={{ params: { ...params, currentTheme: appTheme, initialChapterData: chapter } }} navigation={navigation} />
  );
  return act(async () => {
    if (tree) tree.update(reader);
    else tree = create(reader, { createNodeMock: element => element });
  });
};
// Another page comes over the reader, or goes again.
const cover = covered => {
  mockInFront = !covered;
  return wear(themes.light);
};
const page = () => tree.root.findByType('Page').props;
const say = data => act(async () => page().onMessage({ nativeEvent: { data: JSON.stringify(data) } }));
const named = name => tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === name)[0];
// A while after the tap before it, unless it is a quick one.
const now = Date.now;
let mockLater = 0;
const later = () => { mockLater += 400; };
const press = (name, { quick = false } = {}) => {
  if (!quick) later();
  return act(async () => named(name).props.onPress());
};
// As React Native asks: the latest first, until one has done it.
const back = async () => {
  let done;
  await act(async () => { done = [...mockBack].reverse().some(listener => listener()); });
  return done;
};
// The colour behind the text: of the open page, of what stands around it, of Android's buttons.
const colours = () => [
  mockInjected.map(js => /--bg-color":"(#\w+)"/.exec(js)?.[1]).filter(Boolean).at(-1),
  Object.assign({}, ...tree.root.findByType('SafeAreaView').props.style.filter(Boolean)).backgroundColor,
  mockNavigationBar.at(-1),
];

const begin = async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(Date, 'now').mockImplementation(() => now() + mockLater);
  mockInjected.length = 0;
  mockNavigationBar.length = 0;
  mockBack = [];
  tree = null;
  await loadReaderSettings({ getSettings: async () => ({}), updateSettings: async () => {} });
  await patchReaderSettings(DEFAULTS);
  chapter = {
    workId: '7',
    workTitle: 'Work',
    chapterId: 1,
    chapterTitle: 'One',
    chapterIndex: 0,
    hasNextChapter: true,
    htmlContent: await createCompleteHtml('<div class="userstuff"><p>One</p></div>', '', themes.light),
  };
  await wear(themes.light);
  await say({ type: 'webview-ready', key: '7:1' });
  await say({ type: 'tap', zone: 'middle' });
};
beforeEach(begin);
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
});

test('a link tapped in the chapter opens in the browser, and a page that is not the chapter is not heard', async () => {
  mockOpen.mockClear();
  await say({ type: 'link', url: 'https://e.example/a' });
  await say({ type: 'link', url: 'mailto:someone@e.example' });
  expect(mockOpen.mock.calls).toEqual([['https://e.example/a']]);
  const from = url => act(async () => page().onMessage({
    nativeEvent: { url, data: JSON.stringify({ type: 'link', url: 'https://e.example/b' }) },
  }));
  await from('https://e.example/a');
  expect(mockOpen).toHaveBeenCalledTimes(1);
  await from('about:blank');
  expect(mockOpen).toHaveBeenCalledTimes(2);
});

test('a link that no app opens is told in the language of the app, without its address', async () => {
  const show = jest.spyOn(Toast, 'show');
  mockOpen.mockRejectedValueOnce(new Error('No Activity found to handle Intent { dat=https://e.example/a flg=0x10 }'));
  await say({ type: 'link', url: 'https://e.example/a' });
  expect(show.mock.calls.map(([toast]) => toast)).toEqual([{
    type: 'error',
    text1: 'reader_error_opening_link',
    text2: 'translation_advice_unknown\nNo Activity found to handle Intent { dat=… flg=0x10 }',
  }]);
});

describe('a link to AO3 in the chapter', () => {
  const AO3 = 'https://archiveofourown.org';
  const FIC = `${AO3}/works/9?view_adult=true`;
  const replace = async (url, more) => {
    let loads;
    await act(async () => {
      loads = page().onShouldStartLoadWithRequest({ url, isTopFrame: true, navigationType: 'click', ...more });
    });
    expect(loads).toBe(false);
  };
  const WAYS = [
    ['told by the page', url => say({ type: 'link', url })],
    ['for a window of its own', url => act(async () => page().onOpenWindow({ nativeEvent: { targetUrl: url } }))],
    ['in place of the page', url => replace(url)],
  ];
  const pages = () => mockPush.mock.calls.map(([name, { workId, username }]) => [name, workId ?? username]);
  beforeEach(() => {
    mockOpen.mockClear();
    mockPush.mockClear();
  });
  afterEach(() => {
    mockInFront = true;
    Platform.OS = 'android';
  });

  test.each(WAYS)('%s: a work and a person open in the app, a series in the browser', async (_name, tap) => {
    await tap(FIC);
    expect(pages()).toEqual([['Work', '9']]);
    await cover(false);
    await tap(`${AO3}/users/nightferry/pseuds/Tea`);
    expect(pages().slice(1)).toEqual([['User', 'Tea (nightferry)']]);
    expect(mockOpen).not.toHaveBeenCalled();
    await cover(false);
    await tap(`${AO3}/series/77`);
    expect(mockOpen.mock.calls).toEqual([[`${AO3}/series/77`]]);
    expect(mockPush).toHaveBeenCalledTimes(2);
  });

  test.each(WAYS)('%s: two quick taps open one page', async (_name, tap) => {
    await tap(FIC);
    await tap(FIC);
    // Nor the browser over it, where the second one hits another link.
    await tap(`${AO3}/series/77`);
    expect(pages()).toEqual([['Work', '9']]);
    expect(mockOpen).not.toHaveBeenCalled();
  });

  test.each(WAYS)('%s: another chapter of the work opens in the reader', async (_name, tap) => {
    await tap(`${AO3}/works/7/chapters/2`);
    expect(page().source.html).toContain('<p>Two</p>');
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockOpen).not.toHaveBeenCalled();
  });

  test('the page of the chapter stays as it is under the page that opens, and is told nothing when it is back', async () => {
    const before = page().source.html;
    const told = mockInjected.length;
    await say({ type: 'link', url: FIC });
    await cover(true);
    expect(page().source.html).toBe(before);
    await cover(false);
    expect(page().source.html).toBe(before);
    expect(mockInjected).toHaveLength(told);
  });

  test('nothing opens that nobody has tapped', async () => {
    await replace(FIC, { isTopFrame: false });
    Platform.OS = 'ios';
    await replace(FIC, { navigationType: 'other' });
    expect(mockPush).not.toHaveBeenCalled();
    await replace(FIC);
    expect(pages()).toEqual([['Work', '9']]);
  });

  test('one from a page that has taken the place of the chapter is not heard', async () => {
    await act(async () => page().onMessage({ nativeEvent: { url: `${AO3}/works/7`, data: JSON.stringify({ type: 'link', url: FIC }) } }));
    expect(mockPush).not.toHaveBeenCalled();
  });
});

// The notes for the whole work stand on these.
test('the translation of every chapter knows which is the first one and which the last', async () => {
  const ends = { firstChapterID: 1, lastChapterID: 2 };
  expect(mockTranslated).toMatchObject({ chapterID: 1, ...ends });
  await press('screen_work_next_chapter');
  expect(mockTranslated).toMatchObject({ chapterID: 2, ...ends });
});

test('a paper covers everything at once, one for the light theme of the app and one for the dark ones', async () => {
  await press('reader_tool_light');
  await press('reader_paper_night');
  expect(colours()).toEqual(['#131a2c', '#131a2c', '#131a2c']);
  expect(tree.root.findByType('StatusBar').props.barStyle).toBe('light-content');
  await wear(themes.black);
  expect(colours().slice(0, 2)).toEqual(['#000000', '#000000']);
  await wear(themes.light);
  expect(colours()).toEqual(['#131a2c', '#131a2c', '#131a2c']);
});

test('the size changes in the open page, and the next chapter has it from the start, and its paper', async () => {
  await press('reader_tool_text');
  const slider = named('screen_preferences_label_font_size').findByType('Slider');
  await act(async () => slider.props.onValueChange(1.5));
  expect(mockInjected.at(-1)).toContain('font-size: 1.5em');
  await act(async () => { patchReaderSettings({ paperLight: 'night' }); });
  await press('general_close');
  await press('screen_work_next_chapter');
  expect(page().source.html).toContain('<p>Two</p>');
  expect(page().source.html).toContain('font-size: 1.5em');
  expect(page().source.html).toContain('--bg-color: #131a2c;');
});

test('the second row has three tools; a sheet stands in place of the bars until it is closed, by Back too', async () => {
  const bars = () => ['reader_tool_contents', 'reader_tool_light', 'reader_tool_text'].map(name => !!named(name)?.props.onPress);
  const open = () => ['reader_brightness', 'reader_paper_app', 'screen_preferences_label_font_size'].map(name => !!named(name));
  expect(bars()).toEqual([true, true, true]);
  expect(open()).toEqual([false, false, false]);
  await press('reader_tool_text');
  expect(open()).toEqual([false, false, true]);
  expect(await back()).toBe(true);
  expect(open()).toEqual([false, false, false]);
  await press('reader_tool_light');
  expect(open()).toEqual([true, true, false]);
  await back();
  // Nothing is open any more: Back leaves the reader.
  expect(await back()).toBe(false);
});

test('the list lies over the text until it is closed or a chapter is chosen', async () => {
  const list = () => tree.root.findAllByType('ReaderChapters')[0]?.props;
  await press('reader_tool_contents');
  expect(list()).toMatchObject({ current: 0, shown: true });
  await press('general_close');
  expect(list()).toBeUndefined();
  await press('reader_tool_contents');
  await act(async () => list().onOpen(1));
  expect(list()).toBeUndefined();
  expect(page().source.html).toContain('<p>Two</p>');
});

describe('a chapter that was read to its end before', () => {
  const END = { progress: 1, anchor: { seg: 9, offset: 0.5 } };
  let places;
  beforeEach(async () => {
    places = { 1: END, 2: END, 3: END };
    jest.spyOn(params.progressDAO, 'getPosition').mockImplementation(async (_work, id) => places[id]);
    jest.spyOn(params.progressDAO, 'set').mockImplementation(async (_work, id, progress, anchor) => {
      places[id] = { progress, anchor };
    });
    jest.replaceProperty(params, 'chapterList', [...params.chapterList, { id: 3, title: 'Three' }]);
    await wear(themes.light);
  });
  // The place that the page of the open chapter is sent to, once it is there. By itself it stands at its start.
  const sentTo = async id => {
    mockInjected.length = 0;
    await say({ type: 'webview-ready', key: `7:${id}` });
    const sent = /"restorePosition","payload":(.*)\}\);/.exec(mockInjected.join('\n'));
    return sent && JSON.parse(sent[1]);
  };

  test('begins at its start where the reader goes on to it, and at its end on the way back or from the list', async () => {
    await press('screen_work_next_chapter');
    expect(await sentTo(2)).toBeNull();
    await press('reader_previous_chapter');
    expect(await sentTo(1)).toEqual({ key: '7:1', ...END });
    await press('reader_tool_contents');
    await act(async () => tree.root.findByType('ReaderChapters').props.onOpen(1));
    expect(await sentTo(2)).toEqual({ key: '7:2', ...END });
    // Nobody has moved in any of them.
    expect(places).toEqual({ 1: END, 2: END, 3: END });
  });

  // By a wrong swipe, or to look something up.
  test('stands where it was left after a look into the one before it, but not after a longer way back', async () => {
    await press('screen_work_next_chapter');
    await say({ type: 'scroll', key: '7:2', ...END });
    await press('reader_previous_chapter');
    await say({ type: 'scroll', key: '7:1', progress: 0.4, anchor: null });
    await press('screen_work_next_chapter');
    expect(await sentTo(2)).toEqual({ key: '7:2', ...END });
    await press('screen_work_next_chapter');
    expect(await sentTo(3)).toBeNull();
    await press('reader_previous_chapter');
    await press('reader_previous_chapter');
    await press('screen_work_next_chapter');
    expect(await sentTo(2)).toBeNull();
  });

  test('begins at its start again after such a look where nobody has moved in it', async () => {
    await press('screen_work_next_chapter');
    await press('reader_previous_chapter');
    await press('screen_work_next_chapter');
    expect(await sentTo(2)).toBeNull();
  });

  test('stands where the reader was in it when the one after it could not be loaded', async () => {
    await press('screen_work_next_chapter');
    jest.spyOn(jest.requireMock('../../main/downloads/Downloader'), 'getDownloaded').mockRejectedValue(new Error('offline'));
    const goOnAndBack = async () => {
      await press('screen_work_next_chapter');
      expect(tree.root.findAllByType('Page')).toHaveLength(0);
      expect(tree.root.findAllByType('Text')[0].props.children).toBe('screen_work_toast_failed_to_load_chapter');
      await act(async () => tree.root.findByType('TouchableOpacity').props.onPress());
    };
    await goOnAndBack();
    expect(await sentTo(2)).toBeNull();
    await say({ type: 'scroll', key: '7:2', ...END });
    await goOnAndBack();
    expect(await sentTo(2)).toEqual({ key: '7:2', ...END });
  });

  // Nothing is sent then, and so no request says it.
  test('tells of the pause that AO3 wants, whichever way it was to open', async () => {
    await press('screen_work_next_chapter');
    const pauses = [1, 2, 3].map(retryAt => new RateLimitedError(retryAt));
    const load = jest.spyOn(jest.requireMock('../../main/downloads/Downloader'), 'getDownloaded');
    pauses.forEach(pause => load.mockRejectedValueOnce(pause));
    const leaveError = () => act(async () => tree.root.findByType('TouchableOpacity').props.onPress());
    await press('screen_work_next_chapter');
    await leaveError();
    await press('reader_previous_chapter');
    await leaveError();
    await press('reader_tool_contents');
    await act(async () => tree.root.findByType('ReaderChapters').props.onOpen(2));
    expect(noticeUnlessShown.mock.calls).toEqual(pauses.map(pause => [pause]));
  });
});

test('of two quick taps at one place, the second is not for what the first has opened there or closed', async () => {
  // Whether a touch is kept from it by a view around it.
  const kept = name => {
    let view = named(name);
    while (!view.props.onStartShouldSetResponderCapture) view = view.parent;
    return view.props.onStartShouldSetResponderCapture();
  };
  const list = () => tree.root.findAllByType('ReaderChapters').length > 0;
  await press('reader_tool_light');
  expect(kept('reader_paper_night')).toBe(true);
  later();
  expect(kept('reader_paper_night')).toBe(false);
  await press('general_close');
  await press('reader_tool_contents');
  // Held sideways, the dimmed text beside the list.
  await press('general_close', { quick: true });
  expect(list()).toBe(true);
  // Android's slider would take a touch that JavaScript keeps for itself: the bars themselves are shut.
  const bars = () => tree.root.findAll(({ type, props }) => type === 'Animated.View' && props.onLayout).map(({ props }) => props.pointerEvents);
  const settle = () => act(async () => { await new Promise(done => setTimeout(done, 420)); });
  await settle();
  expect(bars()).toEqual(['auto', 'auto']);
  await press('general_close');
  expect(list()).toBe(false);
  expect(bars()).toEqual(['box-only', 'box-only']);
  await settle();
  expect(bars()).toEqual(['auto', 'auto']);
});

test("Android's buttons under the comments go by the paper, also when the app comes back", async () => {
  const paper = name => act(async () => { patchReaderSettings({ paperLight: name }); });
  const appState = state => act(async () => { mockAppState.forEach(listener => listener(state)); });
  // Dark buttons or light ones: what the dialog was given last.
  const given = () => mockDialogs.splice(0).at(-1);
  await paper('night');
  await press('component_comments_title');
  mockDialogs.length = 0;
  act(() => tree.root.findByType('Modal').props.onShow());
  expect(given()).toBe(false);
  await appState('background');
  expect(given()).toBeUndefined();
  await appState('active');
  expect(given()).toBe(false);
  await paper('white');
  expect(given()).toBe(true);
  await appState('active');
  expect(given()).toBe(true);
  // Under a page that was opened from the comments.
  await cover(true);
  await appState('active');
  expect(given()).toBeUndefined();
  await cover(false);
  expect(given()).toBe(true);
  act(() => tree.root.findByType('Modal').props.onRequestClose());
  await appState('active');
  expect(given()).toBeUndefined();
});

test('a page opened from the comments shows, and they are there again after it', async () => {
  const comments = () => tree.root.findByType('Modal').props.visible;
  await press('component_comments_title');
  await cover(true);
  // Android has taken them away with the reader.
  expect(comments()).toBe(true);
  jest.replaceProperty(Platform, 'OS', 'ios');
  await cover(true);
  expect(comments()).toBe(false);
  await cover(false);
  expect(comments()).toBe(true);
});

describe('a screen reader', () => {
  beforeEach(async () => {
    await act(async () => tree.unmount());
    mockScreenReader = true;
    await begin();
    jest.useFakeTimers();
    mockFocused.length = 0;
  });
  afterEach(() => {
    jest.useRealTimers();
    mockScreenReader = false;
  });
  const focused = () => {
    act(() => { jest.advanceTimersByTime(1000); });
    return mockFocused.splice(0);
  };

  test('goes to what a tool opens, and back to its button', async () => {
    for (const [tool, title] of [['light', 'reader_light_title'], ['text', 'reader_text_title']]) {
      for (const close of [() => press('general_close'), back]) {
        await press(`reader_tool_${tool}`);
        expect(focused()).toEqual([title]);
        await close();
        expect(focused()).toEqual([`reader_tool_${tool}`]);
      }
    }
    await press('reader_tool_contents');
    focused();
    await press('general_close');
    expect(focused()).toEqual(['reader_tool_contents']);
  });

  test('does not reach the text under the list', async () => {
    const hidden = () => {
      let above = tree.root.findByType('Page');
      while (above && above.props.importantForAccessibility !== 'no-hide-descendants') above = above.parent;
      return !!above;
    };
    expect(hidden()).toBe(false);
    await press('reader_tool_contents');
    expect(hidden()).toBe(true);
    focused();
    await press('general_close');
    expect(hidden()).toBe(false);
  });
});
