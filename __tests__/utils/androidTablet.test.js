// What an Android tablet needs beside the layout of the iPad: Back, places in the window and
// the edges of the screen.
import React from 'react';
import { act, create } from 'react-test-renderer';

const TABLET = { width: 1280, height: 800 };
const PHONE = { width: 411, height: 914 };
const ANDROID = { OS: 'android', Version: 36 };
const IPAD = { OS: 'ios', isPad: true, Version: '26.1' };

let mockBack;
let mockWindow;
let mockListeners;
let mockInsets;
/** Loads modules anew for a device; one React for all of them. */
const load = (platform, screen, read) => {
  let loaded;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    jest.doMock('react-native', () => ({
      BackHandler: {
        addEventListener: (_name, listener) => {
          mockBack.push(listener);
          return { remove: () => mockBack.splice(mockBack.indexOf(listener), 1) };
        },
      },
      Dimensions: {
        get: which => (which === 'screen' ? screen : mockWindow),
        addEventListener: (_name, listener) => {
          mockListeners.add(listener);
          return { remove: () => mockListeners.delete(listener) };
        },
      },
      PixelRatio: { getFontScale: () => 1 },
      Platform: { select: options => options.default, ...platform },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      StyleSheet: { create: styles => styles, hairlineWidth: 1, absoluteFill: {} },
      useWindowDimensions: () => mockWindow,
      View: 'View',
    }));
    jest.doMock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: async () => {} }));
    jest.doMock('react-native-safe-area-context', () => ({
      SafeAreaInsetsContext: mockContext,
      useSafeAreaInsets: () => React.useContext(mockContext),
    }));
    jest.doMock('../../main/components/common/AppModal', () => 'Modal');
    loaded = read();
  });
  return loaded;
};
const mockContext = React.createContext(null);
const NONE = { top: 24, right: 0, bottom: 16, left: 0 };

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockBack = [];
  mockWindow = TABLET;
  mockListeners = new Set();
  mockInsets = NONE;
});
afterEach(() => ['react', 'react-native', 'react-native-safe-area-context', '../../main/components/common/AppModal', '@react-native-async-storage/async-storage'].forEach(name => jest.dontMock(name)));

const render = element => {
  let tree;
  act(() => {
    tree = create(element);
  });
  return tree;
};
// As React Native asks: the latest first, until one has done it.
const pressBack = () => [...mockBack].reverse().some(listener => listener());

describe('Back', () => {
  test('closes what became open last, and nothing once it is closed', () => {
    const { useBack } = load(ANDROID, TABLET, () => require('../../main/utils/useBack'));
    const closed = [];
    const Panel = ({ name, open }) => {
      useBack(() => closed.push(name), open);
      return null;
    };
    const both = (form, sidebar) => (
      <>
        <Panel name="sidebar" open={sidebar} />
        <Panel name="form" open={form} />
      </>
    );
    const tree = render(both(true, false));
    act(() => tree.update(both(true, true)));
    // Drawing the form again does not put it in front.
    act(() => tree.update(both(true, true)));
    expect(pressBack()).toBe(true);
    expect(closed).toEqual(['sidebar']);
    act(() => tree.update(both(true, false)));
    pressBack();
    expect(closed).toEqual(['sidebar', 'form']);
    act(() => tree.update(both(false, false)));
    expect(pressBack()).toBe(false);
  });
});

describe('the width of the window', () => {
  const Width = ({ size, report }) => {
    report(size.useWindowWidth());
    return null;
  };
  const measure = (size, width) => act(() => size.onAppLayout({ nativeEvent: { layout: { width } } }));

  test('is what the app itself has in a split screen, whatever the system says', () => {
    const size = load(ANDROID, TABLET, () => require('../../main/utils/windowSize'));
    const widths = [];
    render(<Width size={size} report={width => widths.push(width)} />);
    expect(widths).toEqual([1280]);
    measure(size, 632);
    expect(widths).toEqual([1280, 632]);
    measure(size, 632);
    expect(widths).toHaveLength(2);
  });

  test.each([
    ['a phone', ANDROID, PHONE],
    ['an iPad', IPAD, TABLET],
  ])('%s does not measure', (_name, platform, screen) => {
    expect(load(platform, screen, () => require('../../main/utils/windowSize')).onAppLayout).toBeUndefined();
  });
});

describe('the place of a view', () => {
  const button = {
    measureInWindow: report => report(100, 176, 40, 40),
    measure: report => report(0, 0, 40, 40, 100, 200),
  };
  const at = (platform, view) => {
    const { placeOf } = load(platform, TABLET, () => require('../../main/utils/placeOf'));
    const report = jest.fn();
    placeOf(view, report);
    return report.mock.calls[0];
  };

  test('counts from the corner of the app on Android, and as before on an iPad', () => {
    expect(at(ANDROID, button)).toEqual([100, 200, 40, 40]);
    expect(at(IPAD, button)).toEqual([100, 176, 40, 40]);
  });

  test('of a touch on a card is the point that was touched', () => {
    const { touchedPoint, placeOf } = load(ANDROID, TABLET, () => {
      jest.doMock('../../main/components/Library/BookDetailsModal', () => 'BookDetailsModal');
      jest.doMock('../../main/components/Library/QuickActionsModal', () => 'QuickActionsModal');
      return { ...require('../../main/components/Library/CardDialogs'), ...require('../../main/utils/placeOf') };
    });
    let top = 200;
    const card = {
      measureInWindow: report => report(24, top - 24, 400, 200),
      measure: report => report(0, 0, 400, 200, 24, top),
    };
    const point = touchedPoint(() => ({ current: card }), { nativeEvent: { pageX: 150, pageY: 260 } });
    const report = jest.fn();
    placeOf(point.current, report);
    expect(report).toHaveBeenLastCalledWith(150, 260, 1, 1);
    // The card moves with the window, and the point with it.
    top = 500;
    placeOf(point.current, report);
    expect(report).toHaveBeenLastCalledWith(150, 560, 1, 1);
  });
});

describe('a popover', () => {
  const button = { measure: report => report(0, 0, 40, 40, 100, 730), measureInWindow: report => report(100, 706, 40, 40) };
  // `page`: the insets of a page with a part of the window, inside a page with all of it.
  const open = (platform, page = mockInsets) => {
    jest.useFakeTimers();
    global.requestAnimationFrame = callback => setTimeout(callback, 0);
    global.cancelAnimationFrame = clearTimeout;
    const { Popover, layout } = load(platform, TABLET, () => ({
      Popover: require('../../main/components/common/Popover').default,
      layout: require('../../main/components/app/shellScreen').shellScreenLayout,
    }));
    const tree = render(
      <mockContext.Provider value={mockInsets}>
        {layout({
          route: { name: 'Home' },
          children: (
            <mockContext.Provider value={page}>
              <Popover visible onClose={() => {}} anchorRef={{ current: button }} side="right" theme={{ name: 'light' }} />
            </mockContext.Provider>
          ),
        })}
      </mockContext.Provider>,
    );
    act(() => jest.advanceTimersByTime(1));
    return tree;
  };
  afterEach(() => jest.useRealTimers());
  const panel = tree => tree.root.findAll(node => node.type === 'View' && node.props.accessibilityViewIsModal)[0];

  test('ends above the navigation bar of Android, by the room its window has', () => {
    const tree = open(ANDROID);
    expect(tree.root.findByType('Modal').props).toMatchObject({ statusBarTranslucent: true, navigationBarTranslucent: true });
    expect(panel(tree)).toBeUndefined();
    act(() => tree.root.findByType('Pressable').props.onLayout({ nativeEvent: { layout: { width: 1280, height: 760 } } }));
    const { top, maxHeight } = panel(tree).props.style[1];
    expect(top).toBeGreaterThanOrEqual(24);
    expect(top).toBeLessThanOrEqual(760 - 16);
    expect(maxHeight).toBe(760 - 24 - 16 - 2 * 12);
  });

  test('keeps clear of the bars of the window from a page that ends before them', () => {
    const tree = open(ANDROID, NONE);
    act(() => tree.root.findByType('Pressable').props.onLayout({ nativeEvent: { layout: { width: 1280, height: 760 } } }));
    expect(panel(tree).props.style[1].maxHeight).toBe(760 - 24 - 16 - 2 * 12);
  });

  test('stands on an iPad as before, without waiting for a layout', () => {
    const tree = open(IPAD);
    expect(tree.root.findByType('Pressable').props.onLayout).toBeUndefined();
    expect(panel(tree).props.style[1]).toMatchObject({ left: 148, maxHeight: 800 - 24 - 16 - 2 * 12 });
  });
});

describe('the edges of the screen', () => {
  // What a page gets: its own insets, its width, and the padding before it.
  const page = (platform, insets, route = 'Home') => {
    const { layout, useContentWidth } = load(platform, TABLET, () => ({
      layout: require('../../main/components/app/shellScreen').shellScreenLayout,
      useContentWidth: require('../../main/utils/shell').useContentWidth,
    }));
    const seen = {};
    const Page = () => {
      seen.insets = React.useContext(mockContext);
      seen.width = useContentWidth();
      return null;
    };
    const tree = render(
      <mockContext.Provider value={insets}>{layout({ route: { name: route }, children: <Page /> })}</mockContext.Provider>,
    );
    return { ...seen, padding: tree.root.findByType('View').props.style.paddingLeft };
  };

  test('nothing changes where the camera is not at a side', () => {
    expect(page(ANDROID, NONE)).toEqual({ insets: { ...NONE, left: 0 }, width: 1280 - 260, padding: 260 });
    expect(page(IPAD, NONE)).toEqual(page(ANDROID, NONE));
  });

  test('a page keeps clear of the camera by itself, at either side', () => {
    const insets = { ...NONE, left: 40, right: 30 };
    expect(page(ANDROID, insets)).toEqual({ insets, width: 1280 - 260 - 70, padding: 260 });
  });

  test('without a sidebar the page keeps clear of both itself', () => {
    const insets = { ...NONE, left: 40 };
    expect(page(ANDROID, insets, 'Reader')).toEqual({ insets, width: 1240, padding: 0 });
  });
});
