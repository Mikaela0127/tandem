// Where the reader is in a chapter: what is saved of it, and what of it when the Mac app ends. And what
// comes of taps, swipes and two fingers on the page.
import React, { cloneElement } from 'react';
import { Share } from 'react-native';
import { act, create } from 'react-test-renderer';
import Toast from 'react-native-toast-message';
import { endScript } from '../../main/reader/endScript';
import { DEFAULTS, getReaderSettings, patchReaderSettings } from '../../main/reader/readerSettings';
import { pageThemeJs } from '../../main/reader/pageTheme';
import ChapterReader from '../../main/screens/chapterReader';
import sendKudo from '../../main/web/other/kudoRequest';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockQuit;
const mockShow = jest.fn();
jest.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  Animated: { Value: class {}, View: 'Animated.View', timing: () => ({ start: () => {} }) },
  findNodeHandle: () => 7,
  Linking: {},
  NativeModules: {},
  Platform: { OS: 'ios', isPad: true, isMacCatalyst: true, select: options => options.ios },
  ScrollView: 'ScrollView',
  Share: { share: jest.fn(async () => ({})) },
  StatusBar: 'StatusBar',
  StyleSheet: { create: styles => styles, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  useWindowDimensions: () => ({ width: 1024, height: 768 }),
  View: 'View',
}));
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: 'GestureHandlerRootView' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }) }));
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
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/AccessibleSlider', () => 'Slider');
jest.mock('../../main/components/Reader/commentsScreen', () => ({ CommentsScreen: 'CommentsScreen' }));
jest.mock('../../main/components/Reader/GestureIndicator', () => {
  const { useImperativeHandle } = jest.requireActual('react');
  return ({ ref }) => {
    useImperativeHandle(ref, () => ({ show: mockShow }), []);
    return null;
  };
});
jest.mock('../../main/components/Reader/ReaderDisplay', () => ({ ReaderDisplay: 'ReaderDisplay', ReaderSheet: 'ReaderSheet' }));
jest.mock('../../main/components/Reader/ReaderPanel', () => ({ __esModule: true, default: 'ReaderPanel', PanelHeader: 'PanelHeader' }));
jest.mock('../../main/screens/translation/useChapterTranslation', () => ({
  useChapterTranslation: () => ({ onMessage: () => false, onPageReady: () => {}, script: '', keys: [] }),
}));
jest.mock('../../main/reader/usePageType', () => ({ usePageType: () => 'body{}' }));
jest.mock('../../main/reader/wordRules', () => ({ applyWordReplaceRules: async html => html }));
jest.mock('../../main/storage/jsonSettings', () => ({
  getJsonSettings: async () => ({ allowSelectingText: true }),
  updateJsonSettings: jest.fn(async () => {}),
}));
let mockScreenReader = false;
const mockFocus = jest.fn();
jest.mock('../../main/utils/accessibility', () => ({
  focusScreenReader: view => mockFocus(view),
  hiddenFromScreenReader: () => ({}),
  useScreenReader: () => mockScreenReader,
}));
jest.mock('../../main/utils/useBack', () => ({ useBack: () => {} }));
jest.mock('../../main/utils/inAppBrowser', () => ({}));
jest.mock('../../main/utils/keyCommands', () => ({ useKeyCommands: () => {} }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('../../main/utils/beforeQuit', () => ({ useBeforeQuit: save => { mockQuit = save; } }));
jest.mock('../../main/web/other/kudoRequest', () => jest.fn());

const HALF = { progress: 0.5, anchor: { seg: 12, offset: 0.25 } };
const PANEL = { what: null, where: 'closed', width: 280 };
const PANELS = { left: PANEL, right: PANEL, toggle: () => {}, close: () => {} };

let tree;
let dao;
const history = { getLatestEntry: async () => null, add: jest.fn(async () => {}) };
const library = { updateReadIndex: jest.fn(async () => {}) };
const inject = jest.fn();
const onNext = jest.fn();
const onPrevious = jest.fn();
// The chapter `chapterID`, whose place in the library is `read`: a place, or an error.
const open = async (read, { chapterID = 1, isIncognitoMode = false, ...props } = {}) => {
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
      onNextChapter={onNext}
      onPreviousChapter={onPrevious}
      {...props}
    />
  );
  // Each view knows its name.
  const createNodeMock = ({ props: { accessibilityLabel } }) => ({ injectJavaScript: inject, accessibilityLabel });
  await act(async () => { tree = create(page(chapterID), { createNodeMock }); });
  return {
    turnTo: id => act(async () => tree.update(page(id))),
    change: changes => act(async () => tree.update(cloneElement(page(chapterID), changes))),
  };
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
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockScreenReader = false;
  mockFocused = true;
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
  console.log.mockRestore();
  console.error.mockRestore();
});

const second = () => act(async () => { jest.advanceTimersByTime(1000); });

describe('the place in a chapter', () => {
  const shown = () => tree.root.findByType('Slider').props.value;
  const again = async (place, props) => {
    await open(place, { hasPreviousChapter: true, ...props });
    await restored();
  };

  test('is saved a second after the reader has come there', async () => {
    await open(NOTHING);
    await say('webview-ready');
    await say('scroll', HALF);
    expect(dao.set).not.toHaveBeenCalled();
    await second();
    expect(dao.set.mock.calls).toEqual([['7', 1, HALF.progress, HALF.anchor]]);
    // Also a few lines further on in the same long paragraph.
    await say('scroll', { progress: 0.501, anchor: { seg: 12, offset: 0.27 } });
    await second();
    expect(dao.set).toHaveBeenLastCalledWith('7', 1, 0.501, { seg: 12, offset: 0.27 });
    // Going on writes nothing again.
    await say('swipeEnd', { next: true, distance: 200 });
    expect(dao.set).toHaveBeenCalledTimes(2);
  });

  test('is saved at once when the chapter is left, by whatever way', async () => {
    await open(NOTHING);
    await say('webview-ready');
    await say('scroll', HALF);
    act(() => { jest.advanceTimersByTime(400); });
    await act(async () => tree.unmount());
    expect(dao.set.mock.calls).toEqual([['7', 1, HALF.progress, HALF.anchor]]);
    await second();
    expect(dao.set).toHaveBeenCalledTimes(1);
    await open(NOTHING);
  });

  test.each([['next', 1], ['previous', -1]])('is saved for the %s chapter, also at the start', async (_name, way) => {
    await again(HALF);
    await say('scroll', { progress: 0, anchor: { seg: 0, offset: 0 } });
    await say('swipeEnd', { next: way > 0, distance: 200 });
    expect(way > 0 ? onNext : onPrevious).toHaveBeenCalledTimes(1);
    expect(dao.set.mock.calls).toEqual([['7', 1, 0, { seg: 0, offset: 0 }]]);
  });

  // On Android the page can tell nothing until its last picture is there, and the text shows long before.
  // Here it has 40 paragraphs of 100, and its end is at 3360; the reader has scrolled to `at`.
  describe('in a page that was scrolled before it could tell so', () => {
    let tellAll;
    let grow;
    let underWay = false; // the line that says so stands under a paragraph
    let observer; // ResizeObserver, where the web view has one
    const load = async (place, at, touch, { height = 4000, ...props } = {}) => {
      await open(place, props);
      const element = () => ({ style: { setProperty() {} }, setAttribute() {}, appendChild() {}, addEventListener() {}, classList: { toggle() {} } });
      const body = { ...element(), scrollHeight: height };
      const paragraphs = Array.from({ length: 40 }, (_, i) => ({
        tagName: 'P',
        getClientRects: () => [1],
        getBoundingClientRect: () => ({ top: i * 100 - page.scrollY, bottom: i * 100 + 100 - page.scrollY, height: 100 }),
      }));
      const told = [];
      tellAll = async () => {
        for (const data of told.splice(0)) {
          await act(async () => tree.root.findByType('WebView').props.onMessage({ nativeEvent: { data } }));
        }
      };
      const touched = [];
      const addEventListener = (type, listener) => { if (type === 'touchstart') touched.push(listener); };
      const page = {
        scrollY: at,
        innerWidth: 360,
        innerHeight: 640,
        addEventListener,
        getSelection: () => null,
        scrollTo: (_x, y) => { page.scrollY = y; },
        ResizeObserver: observer,
        ReactNativeWebView: { postMessage: data => told.push(data) },
      };
      // eslint-disable-next-line no-new-func -- the page's script is source text
      const run = js => new Function('window', 'document', js)(page, {
        body,
        head: element(),
        documentElement: element(),
        readyState: 'complete',
        addEventListener,
        createElement: element,
        createElementNS: element,
        getElementById: id => (id === 'workskin' ? { querySelectorAll: () => paragraphs } : null),
        getElementsByTagName: () => [element()],
        querySelector: name => (name === '.tdm-st-waiting' && underWay ? element() : null),
        querySelectorAll: () => [],
      });
      grow = to => { body.scrollHeight = to; };
      inject.mockImplementation(js => { if (js.includes('onMessageFromReactNative')) run(js); });
      run(tree.root.findByType('WebView').props.injectedJavaScript);
      if (touch !== undefined) {
        const finger = [{ clientX: 180, clientY: 300 }];
        touched.forEach(listener => listener({ touches: finger, changedTouches: finger, target: null }));
        page.scrollY += touch;
      }
      for (let i = 0; i < 25; i += 1) {
        const data = told.shift();
        await act(async () => {
          if (data) tree.root.findByType('WebView').props.onMessage({ nativeEvent: { data } });
          else jest.advanceTimersByTime(100);
        });
      }
      return page.scrollY;
    };
    afterEach(() => {
      inject.mockReset();
      underWay = false;
      observer = undefined;
    });
    const SAVED = { progress: 0.6, anchor: { seg: 20, offset: 0.5 } };

    test.each([['a few pixels', 3], ['but not as far as the place', 1200]])('the page goes there still: %s', async (_name, at) => {
      expect(await load(SAVED, at)).toBe(2049);
      expect(dao.set).not.toHaveBeenCalled();
    });

    // Until now a touch has done nothing there.
    test.each([['a few pixels', 3], ['but not as far as the place', 1200]])('nor does a mere touch hold it back: %s', async (_name, at) => {
      expect(await load(SAVED, at, 0)).toBe(2049);
      expect(dao.set).not.toHaveBeenCalled();
    });

    // There is nowhere to scroll, so nothing else tells that it was read.
    const fits = props => load(NOTHING, 0, undefined, { height: 600, ...props });
    const longer = () => act(async () => { jest.advanceTimersByTime(5000); });

    test('one that fits in the window is read by whoever stays there and goes on, not by paging through', async () => {
      await fits();
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set).not.toHaveBeenCalled();
      await longer();
      await tellAll();
      await say('swipeEnd', { next: false, distance: 200 });
      expect(dao.set).not.toHaveBeenCalled();
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set.mock.calls).toEqual([['7', 1, 1, { seg: 0, offset: 0 }]]);
    });

    test('and with no chapter after it, by staying there', async () => {
      await fits({ hasNextChapter: false });
      expect(dao.set).not.toHaveBeenCalled();
      await longer();
      await tellAll();
      expect(dao.set.mock.calls).toEqual([['7', 1, 1, { seg: 0, offset: 0 }]]);
      await longer();
      await tellAll();
      await mockQuit();
      expect(dao.set).toHaveBeenCalledTimes(1);
    });

    test.each([
      ['in incognito mode', { isIncognitoMode: true }],
      ['while that can be on', { isIncognitoMode: 'unknown' }],
      // 120 of the page are the room for the bars, with nothing in them.
      ['of a chapter that goes on below the window', { height: 761 }],
    ])('nothing is kept %s', async (_name, props) => {
      await fits({ hasNextChapter: false, ...props });
      await longer();
      await tellAll();
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set).not.toHaveBeenCalled();
    });

    test('one whose text is all in the window counts, though there is room below it to scroll', async () => {
      await fits({ hasNextChapter: false, height: 760 });
      await longer();
      await tellAll();
      expect(dao.set.mock.calls).toEqual([['7', 1, 1, { seg: 0, offset: 0 }]]);
    });

    test.each([['is longer', 1400, 0], ['fits as well', 640, 1]])('its translation is waited for, and %s', async (_name, height, saves) => {
      underWay = true;
      await fits({ hasNextChapter: false });
      await longer();
      await tellAll();
      expect(dao.set).not.toHaveBeenCalled();
      underWay = false;
      grow(height);
      await longer();
      await tellAll();
      expect(dao.set).toHaveBeenCalledTimes(saves);
    });

    test('text that has become longer than the window is read by scrolling again', async () => {
      await fits();
      await longer();
      await tellAll();
      await say('scroll', HALF);
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set.mock.calls).toEqual([['7', 1, HALF.progress, HALF.anchor]]);
    });

    // Nobody has scrolled: the page has never told where it stands.
    test('one that is longer than the window in larger text is not read by going on, but in smaller text it is again', async () => {
      await fits();
      await longer();
      await tellAll();
      grow(1400);
      await longer();
      await tellAll();
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set).not.toHaveBeenCalled();
      grow(640);
      await longer();
      await tellAll();
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set.mock.calls).toEqual([['7', 1, 1, { seg: 0, offset: 0 }]]);
    });

    test('which the page sees at once where the web view tells it that its text has grown', async () => {
      let grown;
      observer = class { constructor(listener) { grown = listener; } observe() {} };
      await fits();
      await longer();
      await tellAll();
      grow(1400);
      grown();
      await tellAll();
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set).not.toHaveBeenCalled();
      // A chapter that fits is still one where somebody has to stay.
      grow(640);
      grown();
      await tellAll();
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set).not.toHaveBeenCalled();
    });

    test('a translation on its way takes nothing from one that has been read', async () => {
      await fits();
      await longer();
      await tellAll();
      underWay = true;
      await longer();
      await tellAll();
      await say('swipeEnd', { next: true, distance: 200 });
      expect(dao.set.mock.calls).toEqual([['7', 1, 1, { seg: 0, offset: 0 }]]);
    });

    test('a finger that scrolls does', async () => {
      expect(await load(SAVED, 1200, 200)).toBe(1400);
      expect(dao.set).toHaveBeenCalledTimes(1);
    });

    test.each([
      ['on from the place', SAVED, 2500, 0.744, { seg: 25, offset: 0.01 }],
      ['which is known late', () => new Promise(done => setTimeout(done, 300, SAVED)), 2500, 0.744, { seg: 25, offset: 0.01 }],
      ['to the end of the chapter', SAVED, 3360, 1, { seg: 33, offset: 0.61 }],
      ['in a chapter without one', NOTHING, 3360, 1, { seg: 33, offset: 0.61 }],
    ])('the page stays, and the new place is saved: %s', async (_name, place, at, progress, anchor) => {
      expect(await load(typeof place === 'function' ? place() : place, at)).toBe(at);
      expect(dao.set.mock.calls).toEqual([['7', 1, expect.closeTo(progress, 3), { seg: anchor.seg, offset: expect.closeTo(anchor.offset, 3) }]]);
    });
  });

  test('stays as it is saved when only the page moves: a read chapter stays read', async () => {
    const end = { progress: 1, anchor: { seg: 38, offset: 0.4 } };
    await again(end);
    // Its translations have come, or its text is larger now.
    await say('scroll', { progress: 0.84, anchor: { seg: 36, offset: 0 }, moved: false });
    expect(shown()).toBe(0.84);
    await second();
    await mockQuit();
    await say('swipeEnd', { next: true, distance: 200 });
    await say('swipeEnd', { next: false, distance: 200 });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(dao.set).not.toHaveBeenCalled();
    // A page that loads anew goes there too.
    inject.mockClear();
    await say('webview-ready');
    expect(inject.mock.calls.flat().join()).toContain(JSON.stringify({ key: '7:1', ...end }));
  });

  test('is another share of its paragraph in new text, but no more is read, or less', async () => {
    await again({ progress: 1, anchor: { seg: 0, offset: 0.9 } });
    // One paragraph is the whole chapter, and its text is larger now.
    await say('scroll', { progress: 0.84, anchor: { seg: 0, offset: 0.87 }, moved: 'text' });
    expect(shown()).toBe(0.84);
    await second();
    await mockQuit();
    const place = ['7', 1, 1, { seg: 0, offset: 0.87 }];
    expect(dao.set.mock.calls).toEqual([place, place]);
  });

  test('who goes on from the end has read the chapter, also where the end came into sight by itself', async () => {
    const near = { progress: 0.95, anchor: HALF.anchor };
    await again(near);
    await say('scroll', { progress: 0.96, anchor: { seg: 11, offset: 0 }, moved: false });
    await say('swipeEnd', { next: true, distance: 200 });
    await say('scroll', { progress: 0.9998, anchor: { seg: 11, offset: 0 }, moved: false });
    await second();
    await say('swipeEnd', { next: false, distance: 200 });
    expect(dao.set).not.toHaveBeenCalled();
    await say('swipeEnd', { next: true, distance: 200 });
    expect(dao.set.mock.calls).toEqual([['7', 1, 0.9998, HALF.anchor]]);
  });
});

// By "Read again", or by going on to it from the chapter before.
describe('a chapter that is opened to be read from its start', () => {
  const END = { progress: 0.97, anchor: { seg: 38, offset: 0.4 } };
  const again = async (place, props) => {
    const reader = await open(place, { fromStart: true, ...props });
    await say('webview-ready');
    return reader;
  };
  // What the page was told. By itself it stands at its start.
  const told = () => inject.mock.calls.flat().join();

  test('begins there if it was read to its end, and stays read when it is left at once', async () => {
    await again(END);
    expect(told()).not.toContain('restorePosition');
    expect(tree.root.findByType('Slider').props.value).toBe(0);
    // The device has been turned.
    await say('scroll', { ...NOTHING, moved: false });
    await mockQuit();
    await say('swipeEnd', { next: true, distance: 200 });
    await act(async () => tree.unmount());
    expect(dao.set).not.toHaveBeenCalled();
  });

  test('goes on at the place reached since when its page loads anew', async () => {
    await again(END);
    await say('scroll', HALF);
    await second();
    expect(dao.set.mock.calls).toEqual([['7', 1, HALF.progress, HALF.anchor]]);
    await say('webview-ready');
    expect(told()).toContain(JSON.stringify({ key: '7:1', ...HALF }));
  });

  test('begins there also where incognito mode is switched off before anything was read', async () => {
    const { change } = await again(END, { isIncognitoMode: true });
    await change({ settingsDAO: SETTINGS[false] });
    expect(dao.getPosition).toHaveBeenCalledTimes(1);
    expect(told()).not.toContain('restorePosition');
  });

  test('goes on at its place if it was not read to its end', async () => {
    const place = { progress: 0.96, anchor: END.anchor };
    await again(place);
    expect(told()).toContain(JSON.stringify({ key: '7:1', ...place }));
  });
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

  test('is at its place when the settings cannot be read, but leaves no trace: incognito mode can be on', async () => {
    await open(HALF, { isIncognitoMode: 'unknown' });
    expect(dao.getPosition).toHaveBeenCalledTimes(1);
    expect(history.add).not.toHaveBeenCalled();
    expect(library.updateReadIndex).not.toHaveBeenCalled();
    expect(dao.setLastRead).not.toHaveBeenCalled();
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
    expect(dao.set.mock.calls).toEqual([['7', 1, 0.75, null]]);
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

  test.each([['in incognito mode', true], ['while that can be on', 'unknown']])('nothing is written %s', async (_name, isIncognitoMode) => {
    await open(NOTHING, { isIncognitoMode });
    await say('webview-ready');
    await say('scroll', HALF);
    await act(async () => tree.root.findByType('Slider').props.onSlidingComplete(0.75));
    await mockQuit();
    await say('scroll', { progress: 1, anchor: HALF.anchor });
    await second();
    await say('swipeEnd', { next: true, distance: 200 });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(dao.set).not.toHaveBeenCalled();
  });
});

describe('a page whose process the system has ended', () => {
  const ENDS = ['onContentProcessDidTerminate', 'onRenderProcessGone'];
  const page = () => tree.root.findAllByType('WebView')[0];
  const end = (event = ENDS[0]) => act(async () => page().props[event]({ nativeEvent: {} }));
  const pass = ms => act(async () => { jest.advanceTimersByTime(ms); });
  const barsShown = () => tree.root.findAllByType('Animated.View')[0].props.pointerEvents !== 'none';
  const MOVED = { progress: 0.7, anchor: { seg: 20, offset: 0.1 } };

  test.each(ENDS)('gives way to a new one with the same place (%s)', async event => {
    const { change } = await open(HALF);
    await restored();
    await say('scroll', MOVED);
    await second();
    dao.set.mockClear();
    const old = page();
    await end(event);
    // Android's cannot be used any more, whatever comes meanwhile.
    expect(page()).toBeUndefined();
    await change({ currentTheme: { name: 'black' } });
    await pass(0);
    expect(page()).toBeDefined();
    expect(page()).not.toBe(old);
    inject.mockClear();
    await say('webview-ready');
    const sent = inject.mock.calls.map(([js]) => js).join('');
    expect(sent).toContain(`"action":"restorePosition","payload":${JSON.stringify({ key: '7:1', ...MOVED })}`);
    expect(sent).toContain(pageThemeJs({ name: 'black' }));
    // At the top, where it starts, nobody has read.
    await say('scroll', { ...NOTHING, moved: true });
    await second();
    expect(dao.set).not.toHaveBeenCalled();
    expect(barsShown()).toBe(false);
  });

  test('is not loaded without end if it ends each time; the bars show the way out', async () => {
    await open(HALF);
    await restored();
    await end();
    await pass(0);
    await end();
    expect(barsShown()).toBe(true);
    await pass(9999);
    expect(page()).toBeUndefined();
    await pass(1);
    expect(page()).toBeDefined();
    // Much later it is a new matter.
    await pass(10000);
    await end();
    await pass(0);
    expect(page()).toBeDefined();
  });

  test('waits ten seconds at most, also when the clock has been set back', async () => {
    await open(HALF);
    await restored();
    await end();
    await pass(0);
    jest.setSystemTime(Date.now() - 3 * 3600 * 1000);
    await end();
    await pass(10000);
    expect(page()).toBeDefined();
  });

  // Another screen lies over the reader, or is gone again.
  const comeInFront = (change, focused) => {
    mockFocused = focused;
    return change({});
  };

  test('is not loaded under another screen; back in front it comes at once, with the same place', async () => {
    const { change } = await open(HALF);
    await restored();
    await say('scroll', MOVED);
    await second();
    // It has ended once before, so that the next one has to wait.
    await end();
    await pass(0);
    await restored();
    await comeInFront(change, false);
    await end();
    await pass(3600 * 1000);
    expect(page()).toBeUndefined();
    expect(barsShown()).toBe(false);
    dao.set.mockClear();
    await comeInFront(change, true);
    await pass(0);
    expect(page()).toBeDefined();
    expect(barsShown()).toBe(false);
    inject.mockClear();
    await say('webview-ready');
    const sent = inject.mock.calls.map(([js]) => js).join('');
    expect(sent).toContain(`"action":"restorePosition","payload":${JSON.stringify({ key: '7:1', ...MOVED })}`);
    expect(dao.set).not.toHaveBeenCalled();
  });

  test('that is covered during its ten seconds comes when they are over, but only in front', async () => {
    const { change } = await open(HALF);
    await restored();
    await end();
    await pass(0);
    await end();
    await pass(4000);
    await comeInFront(change, false);
    await pass(2000);
    await comeInFront(change, true);
    await pass(3999);
    expect(page()).toBeUndefined();
    await comeInFront(change, false);
    await pass(60 * 1000);
    expect(page()).toBeUndefined();
    await comeInFront(change, true);
    await pass(0);
    expect(page()).toBeDefined();
  });

  test('is not waited for by a reader that is closed', async () => {
    await open(HALF);
    await restored();
    await end();
    await pass(0);
    const timers = jest.spyOn(global, 'setTimeout');
    const cleared = jest.spyOn(global, 'clearTimeout');
    await end();
    const { value } = timers.mock.results[timers.mock.calls.findIndex(([, wait]) => wait === 10000)];
    expect(cleared).not.toHaveBeenCalledWith(value);
    act(() => tree.unmount());
    expect(cleared).toHaveBeenCalledWith(value);
    timers.mockRestore();
    cleared.mockRestore();
  });
});

// The buttons there and what they do: endScript.test.js and useChapterEnd.test.js.
describe('at the end of a chapter', () => {
  const kudos = { get: jest.fn(async () => null), add: jest.fn(async () => {}) };
  const heart = () => {
    const last = inject.mock.calls.flat().filter(js => js.includes('tdmSetEnd(')).at(-1);
    return JSON.parse(last.match(/tdmSetEnd\((\{.*\})\)/)[1]).kudos;
  };

  test.each([['', false], [' in incognito mode too', true]])('kudos are given from the page%s', async (_name, isIncognitoMode) => {
    sendKudo.mockResolvedValue('sent');
    await open(NOTHING, { kudoHistoryDAO: kudos, isIncognitoMode });
    expect(tree.root.findByType('WebView').props.injectedJavaScript).toContain(endScript);
    await restored();
    expect(heart()).toMatchObject({ given: false, busy: false });
    // A page that is on its way out.
    await say('end', { action: 'kudos', chapterID: 2 });
    expect(sendKudo).not.toHaveBeenCalled();
    await say('end', { action: 'kudos' });
    expect(sendKudo.mock.calls).toEqual([['7']]);
    expect(kudos.add.mock.calls).toEqual([[expect.objectContaining({ workId: '7' })]]);
    expect(heart()).toMatchObject({ given: true, busy: false });
    // Under the bar at the top.
    expect(Toast.show.mock.calls).toEqual([[expect.objectContaining({ topOffset: 32 })]]);
  });

  test('the share sheet points at the button, also where the web view ends above the bar', async () => {
    mockScreenReader = true;
    await open(NOTHING, { workTitle: 'A Title', workDAO: { get: async () => null } });
    const [, bar] = tree.root.findAll(({ type, props }) => type === 'Animated.View' && props.onLayout);
    await act(async () => bar.props.onLayout({ nativeEvent: { layout: { height: 70 } } }));
    await say('end', { action: 'share', place: { left: 0.5, width: 0.25, bottom: 100, height: 44 } });
    expect(Share.share.mock.calls).toEqual([[expect.objectContaining({ title: 'A Title' }), expect.objectContaining({ anchor: 7 })]]);
    const [view] = tree.root.findAll(({ type, props }) => type === 'View' && props.collapsable === false);
    expect(Object.assign({}, ...view.props.style)).toMatchObject({ left: '50%', width: '25%', bottom: 170 });
  });
});

// With the dates of the chapters shown, the only chapter of a work has an id of its own.
test.each([[1, { singleChapter: true, workOrChapterId: '7' }], [2, { singleChapter: false, workOrChapterId: 71 }]])(
  'the comments of a work with %i chapters are its own',
  async (totalChapters, asked) => {
    await open(NOTHING, { chapterID: 71, totalChapters, panels: { ...PANELS, right: { ...PANEL, what: 'comments', where: 'over' } } });
    expect(tree.root.findByType('CommentsScreen').props).toMatchObject(asked);
  },
);

describe('a panel over the text, with a screen reader', () => {
  const over = { ...PANELS, right: { ...PANEL, what: 'comments', where: 'over' } };

  test('gives the focus back to its button when it closes', async () => {
    mockScreenReader = true;
    const { change } = await open(NOTHING, { panels: over });
    await change({ panels: { ...over, right: { ...over.right, where: 'closed' } } });
    act(() => { jest.advanceTimersByTime(100); });
    expect(mockFocus.mock.calls).toEqual([[expect.objectContaining({ accessibilityLabel: 'component_comments_title' })]]);
  });

  test('keeps it where another one takes its place, or without a screen reader', async () => {
    mockScreenReader = true;
    const { change } = await open(NOTHING, { panels: over });
    await change({ panels: { ...over, right: { ...over.right, what: 'display' } } });
    await second();
    mockScreenReader = false;
    await change({ panels: PANELS });
    await second();
    expect(mockFocus).not.toHaveBeenCalled();
  });

  test('keeps it where the window has become wide enough for both', async () => {
    mockScreenReader = true;
    const { change } = await open(NOTHING, { panels: over });
    await change({ panels: { ...over, right: { ...over.right, where: 'beside' } } });
    await second();
    expect(mockFocus).not.toHaveBeenCalled();
  });
});

describe('fingers on the page', () => {
  beforeEach(() => patchReaderSettings(DEFAULTS));

  const RESTED = { atStart: false, atEnd: false, rested: true };
  const tap = (zone, at) => say('tap', { ...RESTED, zone, ...at });
  // What takes a touch on the bars: 'none', they are hidden; 'box-only', nothing that is in them.
  const bars = () => tree.root.findAll(({ type, props }) => type === 'Animated.View' && props.onLayout).map(({ props }) => props.pointerEvents);
  const barsShown = () => bars()[0] !== 'none';
  // What the page was told to do since the last look: `scrollBy` with its parts of the window.
  const moves = () => {
    const found = inject.mock.calls.flatMap(([js]) => [...js.matchAll(/"action":"scrollBy","payload":(\{.*?\})/g)]);
    inject.mockClear();
    return found.map(([, payload]) => JSON.parse(payload).pages);
  };
  const options = () => JSON.parse(tree.root.findByType('WebView').props.injectedJavaScript.match(/window\.tdmGestures = (\{.*?\});/)[1]);
  const start = async (place = HALF, props) => {
    await open(place, { hasPreviousChapter: true, ...props });
    await restored();
    inject.mockClear();
  };

  test('a tap at a side moves the text by a screen, one in the middle shows the bars', async () => {
    await start();
    await tap('right');
    await tap('left');
    expect(moves()).toEqual([0.88, -0.88]);
    expect(barsShown()).toBe(false);
    await tap('middle');
    expect(barsShown()).toBe(true);
    // The bars go first, wherever the tap is.
    await tap('right');
    expect(barsShown()).toBe(false);
    expect(moves()).toEqual([]);
    await tap('right');
    expect(moves()).toEqual([0.88]);
  });

  test('the second of two quick taps is not for the bars that the first has brought', async () => {
    await start();
    expect(bars()).toEqual(['none', 'none']);
    await tap('middle');
    expect(bars()).toEqual(['box-only', 'box-only']);
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(bars()).toEqual(['auto', 'auto']);
    await tap('middle');
    expect(bars()).toEqual(['none', 'none']);
  });

  test('a tap at the end opens the next chapter, once the page has rested there', async () => {
    await start();
    await say('scroll', { progress: 1, anchor: HALF.anchor });
    await tap('right', { atEnd: true, rested: false });
    expect(onNext).not.toHaveBeenCalled();
    await tap('right', { atEnd: true });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(dao.set.mock.calls).toEqual([['7', 1, 1, HALF.anchor]]);
    expect(moves()).toEqual([]);
  });

  test.each([
    ['the switch is off', () => patchReaderSettings({ sideTaps: false })],
    ['a screen reader reads', () => { mockScreenReader = true; }],
  ])('a tap at a side is one like in the middle while %s', async (_name, change) => {
    change();
    await start();
    const before = barsShown();
    await tap('right');
    expect(moves()).toEqual([]);
    // A screen reader keeps the bars anyway.
    expect(barsShown()).toBe(true);
    expect(before).toBe(mockScreenReader);
    expect(Toast.show).not.toHaveBeenCalled();
  });

  test('what a tap does is said once', async () => {
    await start();
    await tap('middle');
    await tap('right');
    expect(Toast.show.mock.calls.map(([{ text1 }]) => text1)).toEqual(['reader_tap_hint']);
    expect(getReaderSettings().hintSeen).toBe(true);
  });

  test('and stands under the bar that the tap has brought', async () => {
    await start();
    const bar = tree.root.findAll(node => node.props.onLayout && [node.props.style].flat(9).some(style => style?.top === 0))[0];
    await act(async () => bar.props.onLayout({ nativeEvent: { layout: { height: 56 } } }));
    await tap('middle');
    expect(Toast.show.mock.calls[0][0].topOffset).toBe(24 + 56 + 8);
  });

  test('a swipe that went far enough changes the chapter and saves the place', async () => {
    await start();
    await say('scroll', { progress: 0.6, anchor: HALF.anchor });
    await say('swipe', { next: true, distance: 60 });
    expect(mockShow).toHaveBeenLastCalledWith({ swipe: 60, next: true });
    for (const distance of [95, undefined, null]) await say('swipeEnd', { next: true, distance });
    expect(mockShow).toHaveBeenLastCalledWith(null);
    expect(onNext).not.toHaveBeenCalled();
    await say('swipeEnd', { next: true, distance: 96 });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrevious).not.toHaveBeenCalled();
    expect(dao.set).toHaveBeenLastCalledWith('7', 1, 0.6, HALF.anchor);
    await say('swipeEnd', { next: false, distance: 200 });
    expect(onPrevious).toHaveBeenCalledTimes(1);
  });

  test('so does a pull', async () => {
    await start();
    await say('pull', { distance: 80 });
    expect(mockShow).toHaveBeenLastCalledWith({ pull: 80 });
    await say('pullEnd', { distance: 150 });
    expect(mockShow).toHaveBeenLastCalledWith(null);
    expect(onNext).not.toHaveBeenCalled();
    await say('pullEnd', { distance: 151 });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  test('two fingers change the size, in its steps and only when they let go', async () => {
    await start();
    await say('pinch', { scale: 1.33 });
    expect(mockShow).toHaveBeenLastCalledWith({ size: 1.3 });
    expect(getReaderSettings().customSize).toBe(false);
    await say('pinchEnd', { scale: 1.33 });
    expect(mockShow).toHaveBeenLastCalledWith(null);
    expect(getReaderSettings()).toMatchObject({ size: 1.3, customSize: true });
    // From the size that there is now, and not beyond the smallest one.
    await say('pinch', { scale: -0.5 });
    expect(mockShow).toHaveBeenLastCalledWith({ size: 0.5 });
    await say('pinchEnd', { scale: null });
    expect(getReaderSettings().size).toBe(1.3);
  });

  test('the page is told which gestures there are', async () => {
    // On a Mac no finger moves over the page.
    await start();
    expect(options()).toEqual({ previous: false, next: false, pinch: true });
  });
});
