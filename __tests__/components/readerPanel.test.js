// The panels of the reader on an Android tablet: Back, the camera at a side, the screen
// reader's view of what lies under them. An iPad keeps what it had.
import React from 'react';
import { act, create } from 'react-test-renderer';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockInsets = { top: 24, right: 0, bottom: 16, left: 0 };
let mockWidth = 800;
let mockBack = [];
let mockFocused = true;
let mockScreenReader = false;
const mockFocus = jest.fn();
const load = platform => {
  let loaded;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    jest.doMock('react-native', () => ({
      AccessibilityInfo: {
        addEventListener: () => ({ remove: () => {} }),
        isScreenReaderEnabled: async () => mockScreenReader,
        sendAccessibilityEvent: (view, event) => mockFocus(view, event),
      },
      BackHandler: {
        addEventListener: (_name, listener) => {
          mockBack.push(listener);
          return { remove: () => mockBack.splice(mockBack.indexOf(listener), 1) };
        },
      },
      Dimensions: { get: () => ({ width: mockWidth, height: 800 }), addEventListener: () => ({ remove: () => {} }) },
      NativeModules: {},
      PixelRatio: { getFontScale: () => 1 },
      Platform: { select: options => options.default, ...platform },
      Pressable: 'Pressable',
      StyleSheet: { create: styles => styles, hairlineWidth: 1, absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } },
      Text: 'Text',
      TouchableOpacity: 'TouchableOpacity',
      View: 'View',
    }));
    jest.doMock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => mockInsets }));
    jest.doMock('react-native-vector-icons/MaterialIcons', () => 'Icon');
    jest.doMock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
    jest.doMock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
    jest.doMock('@react-navigation/native', () => ({ useIsFocused: () => mockFocused }));
    jest.doMock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: async () => {} }));
    loaded = {
      ReaderPanel: require('../../main/components/Reader/ReaderPanel').default,
      PanelHeader: require('../../main/components/Reader/ReaderPanel').PanelHeader,
      useReaderPanels: require('../../main/utils/readerPanels').useReaderPanels,
      useContentWidth: require('../../main/utils/shell').useContentWidth,
    };
  });
  return loaded;
};
const ANDROID = { OS: 'android', Version: 36 };
const IPAD = { OS: 'ios', isPad: true, Version: '26.1' };

/** Both panels, as the reader has them. */
const reader = platform => {
  const { ReaderPanel, PanelHeader, useReaderPanels, useContentWidth } = load(platform);
  const seen = {};
  const Content = () => {
    seen.width = useContentWidth();
    return <PanelHeader title="Title" onClose={() => {}} theme={{}} />;
  };
  const Reader = () => {
    const panels = useReaderPanels();
    seen.panels = panels;
    return ['left', 'right'].map(side => (
      <ReaderPanel
        key={side}
        side={side}
        panel={panels[side]}
        besideOther={side === 'right' && panels.left.where === 'beside'}
        onClose={() => panels.close(side)}
        theme={{}}
      >
        <Content />
      </ReaderPanel>
    ));
  };
  act(() => {
    seen.tree = create(<Reader />, { createNodeMock: ({ props: { children } }) => children });
  });
  seen.where = () => [seen.panels.left.where, seen.panels.right.where];
  seen.press = (side, what) => act(() => seen.panels.toggle(side, what));
  seen.again = () => act(() => seen.tree.update(<Reader />));
  const flat = style => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {});
  seen.style = () => flat(seen.tree.root.findByProps({ accessibilityViewIsModal: true }).props.style);
  seen.backdrop = () => flat(seen.tree.root.findByType('Pressable').props.style);
  return seen;
};
// As React Native asks: the latest first, until one has done it.
const back = () => {
  let done;
  act(() => {
    done = [...mockBack].reverse().some(listener => listener());
  });
  return done;
};

beforeEach(() => {
  mockBack = [];
  mockWidth = 800;
  mockFocused = true;
  mockScreenReader = false;
  mockFocus.mockClear();
  Object.assign(mockInsets, { left: 0, right: 0 });
});

describe('a screen reader', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  // The system has said first whether one is on.
  const wait = async () => {
    await act(async () => {});
    act(() => jest.advanceTimersByTime(300));
  };

  test('goes to the title of a panel that lies over the text', async () => {
    mockScreenReader = true;
    reader(ANDROID).press('left', 'chapters');
    await wait();
    expect(mockFocus.mock.calls).toEqual([['Title', 'focus']]);
  });

  test('stays where it is when the panel stands beside the text', async () => {
    mockScreenReader = true;
    mockWidth = 1280;
    reader(ANDROID).press('left', 'chapters');
    await wait();
    expect(mockFocus).not.toHaveBeenCalled();
  });
});

describe('Back', () => {
  test('closes a panel over the text, and then leaves the page', () => {
    const { press, where } = reader(ANDROID);
    press('right', 'comments');
    expect(where()).toEqual(['closed', 'over']);
    expect(back()).toBe(true);
    expect(where()).toEqual(['closed', 'closed']);
    expect(back()).toBe(false);
  });

  test('of two beside the text closes the one opened last', () => {
    mockWidth = 1280;
    const { press, where } = reader(ANDROID);
    press('right', 'comments');
    press('left', 'chapters');
    expect(where()).toEqual(['beside', 'beside']);
    back();
    expect(where()).toEqual(['closed', 'beside']);
    back();
    expect(where()).toEqual(['closed', 'closed']);
  });

  test('is not taken by a panel that is away, or under another page', () => {
    mockWidth = 1280;
    const { press, where, again } = reader(ANDROID);
    press('left', 'chapters');
    mockFocused = false;
    again();
    expect(back()).toBe(false);
    mockFocused = true;
    mockWidth = 600;
    again();
    expect(where()).toEqual(['away', 'closed']);
    expect(back()).toBe(false);
  });
});

describe('a camera at a side', () => {
  test('gets no content of a panel over the text, which still goes to the edge', () => {
    Object.assign(mockInsets, { left: 40, right: 30 });
    const seen = reader(ANDROID);
    const { press, style, backdrop } = seen;
    press('left', 'chapters');
    expect(style()).toMatchObject({ left: 0, right: 'auto', width: 280 + 40, paddingLeft: 40, paddingTop: 24 });
    expect(backdrop()).toMatchObject({ left: 0, right: 0, top: 0 });
    expect(seen.width).toBe(280);
    back();
    // Inside the reader, which starts beside the camera and under the status bar.
    press('right', 'comments');
    expect(style()).toMatchObject({ left: 'auto', right: -30, top: -24, width: 360 + 30, paddingRight: 30 });
    expect(backdrop()).toMatchObject({ left: -40, right: -30, top: -24 });
  });

  test('a panel as wide as the window keeps clear of it at both sides', () => {
    mockWidth = 440;
    Object.assign(mockInsets, { left: 40 });
    const { press, style } = reader(ANDROID);
    press('right', 'comments');
    expect(style()).toMatchObject({ left: -40, width: 'auto', paddingLeft: 40 });
  });

  test('takes its strip from the room beside the text', () => {
    mockWidth = 1220;
    const without = reader(ANDROID);
    without.press('left', 'chapters');
    without.press('right', 'comments');
    expect(without.where()).toEqual(['beside', 'beside']);
    Object.assign(mockInsets, { left: 40 });
    without.again();
    expect(without.where()).toEqual(['away', 'beside']);
  });
});

test('on an iPad a panel over the text stands as before', () => {
  mockWidth = 834;
  const { press, style, backdrop } = reader(IPAD);
  press('right', 'comments');
  expect(style()).toMatchObject({ position: 'absolute', top: -24, bottom: 0, left: 'auto', width: 360, paddingTop: 24 });
  expect(style().right).toBeCloseTo(0);
  expect(backdrop().top).toBe(-24);
});
