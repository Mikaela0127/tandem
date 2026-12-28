/* eslint-disable no-new-func -- the page's script is source text; the test runs it as the web view would */
// The app's pages in the web view that Android 7.0 came with, Chromium 52. It reads JavaScript up to
// ES2016, and of a script with anything newer in it nothing runs: the page is dead then.
import React from 'react';
import { Linter } from 'eslint';
import { act, create } from 'react-test-renderer';
import ChapterReader from '../main/screens/chapterReader';
import WholeWorkHost from '../main/screens/translation/WholeWorkHost';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockHost;
jest.mock('react-native', () => ({
  Animated: { Value: class {}, View: 'Animated.View', timing: () => ({ start: () => {} }) },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  Dimensions: { get: () => ({ width: 360, height: 640 }) },
  Linking: {},
  NativeModules: {},
  Platform: { OS: 'android', Version: 24, select: options => options.default },
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  useWindowDimensions: () => ({ width: 360, height: 640 }),
  View: 'View',
}));
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: 'GestureHandlerRootView' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle' }));
jest.mock('react-native-toast-message', () => ({ show: () => {} }));
jest.mock('react-i18next', () => {
  const t = key => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true, useNavigation: () => ({ goBack: () => {} }) }));
jest.mock('../main/components/common/AppModal', () => 'Modal');
jest.mock('../main/components/common/AccessibleSlider', () => 'Slider');
jest.mock('../main/components/Reader/commentsScreen', () => ({ CommentsScreen: 'CommentsScreen' }));
jest.mock('../main/components/Reader/GestureIndicator', () => () => null);
jest.mock('../main/components/Reader/ReaderDisplay', () => ({ ReaderDisplay: 'ReaderDisplay', ReaderSheet: 'ReaderSheet' }));
jest.mock('../main/components/Reader/ReaderPanel', () => ({ __esModule: true, default: 'ReaderPanel', PanelHeader: 'PanelHeader' }));
jest.mock('../main/downloads/Downloader', () => ({ downloadChapter: async () => {}, isDownloaded: async () => true }));
jest.mock('../main/reader/usePageType', () => ({ usePageType: () => 'body{}' }));
jest.mock('../main/reader/wordRules', () => ({ applyWordReplaceRules: async html => html }));
jest.mock('../main/screens/translation/useChapterTranslation', () => ({
  useChapterTranslation: () => ({
    onMessage: () => false,
    onPageReady: () => {},
    script: jest.requireActual('../main/reader/translationScript').TRANSLATION_SCRIPT_BODY,
    keys: [],
  }),
}));
jest.mock('../main/screens/translation/wholeWorkJobs', () => ({
  attachWholeWorkHost: host => {
    mockHost = host;
    return () => {};
  },
  wholeWorkJobs: { init: async () => {}, setActive: () => {} },
}));
jest.mock('../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}), updateJsonSettings: async () => {} }));
jest.mock('../main/utils/accessibility', () => ({ hiddenFromScreenReader: () => ({}), useScreenReader: () => false }));
jest.mock('../main/utils/beforeQuit', () => ({ useBeforeQuit: () => {} }));
jest.mock('../main/utils/inAppBrowser', () => ({}));
jest.mock('../main/utils/keyCommands', () => ({ useKeyCommands: () => {} }));
jest.mock('../main/utils/useBack', () => ({ useBack: () => {} }));
jest.mock('../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('../main/web/worksScreen/fetchChapter', () => ({ fetchChapterWithTheme: async () => '<p>One</p>' }));
jest.mock('../main/web/other/kudoRequest', () => jest.fn());

let tree;
let injected;
const render = element =>
  act(async () => {
    tree = create(element, { createNodeMock: () => ({ injectJavaScript: js => injected.push(js) }) });
  });
const page = () => tree.root.findByType('WebView').props;
const say = message => act(async () => page().onMessage({ nativeEvent: { data: JSON.stringify(message) } }));

const openChapter = () =>
  render(
    <ChapterReader
      currentTheme={{ name: 'light' }}
      workId="7"
      chapterID={1}
      currentChapterIndex={0}
      totalChapters={1}
      htmlContent="<p>One</p>"
      jsonSettings={{ allowSelectingText: false }}
      progressDAO={{ getPosition: async () => ({ progress: 0.5, anchor: null }), setLastRead: async () => {} }}
      historyDAO={{ getLatestEntry: async () => null, add: async () => {} }}
      libraryDAO={{ updateReadIndex: async () => {} }}
      settingsDAO={{ getSettings: async () => ({ isIncognitoMode: false }) }}
      panels={{ left: { where: 'closed' }, right: { where: 'closed' }, toggle: () => {}, close: () => {} }}
    />,
  );

// What of these scripts it cannot read, each put into the page as Android's web view does it.
const unread = scripts =>
  scripts.flatMap(js =>
    new Linter().verify(`(function() {\n${js};\n})();`, { parserOptions: { ecmaVersion: 2016 } }).map(({ message }) => message),
  );

beforeEach(() => {
  injected = [];
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  act(() => tree.unmount());
  console.log.mockRestore();
});

test('it can read the script of a chapter, and the commands that follow', async () => {
  await openChapter();
  await say({ type: 'webview-ready', key: '7:1' });
  expect(injected.join()).toContain('restorePosition');
  expect(unread([page().injectedJavaScript, ...injected])).toEqual([]);
});

test('it can read those of the page that takes the paragraphs out of a chapter for a whole work', async () => {
  await render(<WholeWorkHost settingsDAO={{}} />);
  await act(async () => { mockHost.segments('7', 1).catch(() => {}); });
  await say({ type: 'job-ready', key: 'job:7:1:1' });
  expect(injected.join()).toContain('"cmd":"init"');
  expect(unread([page().injectedJavaScript, ...injected])).toEqual([]);
});

// There <html> does not tell where the page stands, and moves nothing; and scrollTo() knows two numbers only.
test('the slider and a tap at the side move the page', async () => {
  await openChapter();
  const window = {
    innerHeight: 600,
    innerWidth: 360,
    scrollY: 0,
    addEventListener: () => {},
    matchMedia: () => ({ matches: false }),
    scrollTo: (...place) => {
      if (place.length < 2) throw new TypeError("Failed to execute 'scrollTo' on 'Window': 2 arguments required, but only 1 present.");
      window.scrollY = place[1];
    },
  };
  const element = () => ({ appendChild: () => {}, setAttribute: () => {}, style: { setProperty: () => {} } });
  const document = {
    addEventListener: () => {},
    body: { ...element(), scrollHeight: 2600 },
    createElement: element,
    documentElement: element(),
    getElementById: () => null,
    getElementsByTagName: () => [element()],
    querySelectorAll: () => [],
  };
  // Its clock would keep Jest from ending.
  new Function('window', 'document', 'setInterval', page().injectedJavaScript)(window, document, () => 0);
  await act(async () => tree.root.findByType('Slider').props.onValueChange(0.5));
  new Function('window', injected.pop())(window);
  expect(window.scrollY).toBe(1000);
  await say({ type: 'tap', zone: 'right', atStart: false, atEnd: false, rested: true });
  new Function('window', injected.pop())(window);
  expect(window.scrollY).toBe(1000 + 0.88 * 600);
});
