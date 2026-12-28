// The tools of the reader: brightness, papers, font and layout, as a sheet on a phone and in a panel on a
// tablet.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { takeFont } from '../../main/reader/fontFile';
import { DEFAULTS, getReaderSettings, patchReaderSettings } from '../../main/reader/readerSettings';
import { ReaderDisplay, ReaderSheet, TextSettings } from '../../main/components/Reader/ReaderDisplay';
import { setBrightness } from '../../main/utils/readingScreen';
import { themes } from '../../main/utils/themes';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockSpoken = [];
let mockTextScale = 1;
let mockHeight = 800;
let mockScreenReader = false;
jest.mock('react-native', () => ({
  AccessibilityInfo: {
    addEventListener: () => ({ remove: () => {} }),
    announceForAccessibility: words => mockSpoken.push(words),
    isScreenReaderEnabled: async () => mockScreenReader,
    sendAccessibilityEvent: (view, event) => mockSpoken.push(`${event} ${view}`),
  },
  Dimensions: { get: () => ({ width: 360, height: 800 }), addEventListener: () => ({ remove: () => {} }) },
  NativeModules: { ReadingScreen: { look: async () => ({ light: 0.5 }) } },
  PixelRatio: { getFontScale: () => mockTextScale },
  Platform: { OS: 'android', select: options => options.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, flatten: style => Object.assign({}, ...[style].flat(9)), hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  useWindowDimensions: () => ({ width: 360, height: mockHeight }),
  View: 'View',
}));
jest.mock('react-native-reanimated', () => {
  const animation = { duration: () => animation };
  return { __esModule: true, default: { View: 'View' }, FadeInDown: animation, FadeOutDown: animation };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }) }));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle', Path: 'Path' }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('@react-native-community/slider', () => 'Slider');
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, values) => (values ? `${key}(${values.what})` : key) }),
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('../../main/storage/jsonSettings', () => ({
  getJsonSettings: async () => ({}),
  updateJsonSettings: async () => {},
}));
jest.mock('../../main/reader/fontFile', () => ({ takeFont: jest.fn() }));
jest.mock('../../main/components/common/Segmented', () => 'Segmented');

const open = element => {
  let tree;
  act(() => {
    tree = create(element, { createNodeMock: ({ props: { children } }) => children });
  });
  const all = props => tree.root.findAll(node => typeof node.type === 'string' && Object.keys(props).every(key => node.props[key] === props[key]));
  return {
    tree,
    named: name => all({ accessibilityLabel: name })[0],
    all,
    // What is written on the screen.
    words: () => tree.root.findAll(node => node.type === 'Text').map(node => [node.props.children].flat().join('')),
    press: name =>
      act(() => {
        all({ accessibilityLabel: name })[0].props.onPress();
      }),
    segments: () => tree.root.findAll(node => node.type === 'Segmented').map(node => node.props),
  };
};
const sheet = (tool, props) =>
  open(<ReaderSheet tool={tool} theme={themes.light} appTheme={themes.light} onClose={() => {}} onHeight={() => {}} {...props} />);
const text = props => open(<TextSettings theme={themes.light} chinese={{ serif: true, kai: false }} {...props} />);

beforeEach(() => {
  mockSpoken.length = 0;
  mockTextScale = 1;
  mockHeight = 800;
  mockScreenReader = false;
  takeFont.mockClear();
  act(() => {
    patchReaderSettings(DEFAULTS);
  });
});

describe('brightness', () => {
  const pill = ({ all }) => all({ accessibilityRole: 'button' }).find(node => node.props.accessibilityState?.selected !== undefined);
  // Lit while the brightness is the system's: its fill and its words.
  const look = opened => [pill(opened), pill(opened).findByType('Text')].map(({ props }) => {
    const { backgroundColor, color } = Object.assign({}, ...[props.style].flat(9));
    return backgroundColor ?? color;
  });
  const slider = ({ named }) => named('reader_brightness').findByType('Slider');
  // The sheet has asked for the system's brightness once it is open.
  const light = async props => {
    const opened = sheet('light', props);
    await act(async () => {});
    return opened;
  };
  afterEach(() => act(() => setBrightness(null)));

  test("is the system's until the slider is moved, and again after a tap on its button", async () => {
    const { dark } = themes;
    const opened = await light({ theme: dark });
    expect(opened.words()).toEqual(expect.arrayContaining(['reader_light_title', 'reader_background', 'reader_brightness_system']));
    // Half of the light of an Android device is far beyond the middle of its slider.
    expect(slider(opened).props.value).toBeCloseTo(0.87, 2);
    expect(opened.named('reader_brightness').props.accessibilityValue).toEqual({ text: '87%' });
    expect(pill(opened).props.accessibilityState).toEqual({ selected: true });
    expect(look(opened)).toEqual([dark.accentFill, dark.onAccent]);
    act(() => slider(opened).props.onValueChange(0.25));
    expect(slider(opened).props.value).toBe(0.25);
    expect(pill(opened).props.accessibilityState).toEqual({ selected: false });
    expect(look(opened)).toEqual([dark.inputBackground, dark.textColor]);
    act(() => pill(opened).props.onPress());
    expect(slider(opened).props.value).toBeCloseTo(0.87, 2);
    expect(pill(opened).props.accessibilityState).toEqual({ selected: true });
  });

  test('has the small sun at the dark end of the slider', async () => {
    const { all } = await light();
    const names = tree => tree.map(({ props }) => props.name).filter(name => /^brightness/.test(name));
    expect(names(all({ size: 22 }))).toEqual(['brightness-low', 'brightness-high']);
  });

  test('goes by steps with a screen reader, and each one counts', async () => {
    const opened = await light();
    act(() => slider(opened).props.onValueChange(0.3));
    act(() => {
      const { onAccessibilityAction } = opened.named('reader_brightness').props;
      onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
      onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
    });
    expect(opened.named('reader_brightness').props.accessibilityValue).toEqual({ text: '20%' });
  });

  test('is not there where the app cannot set it, and the title does not promise it', () => {
    let Sheet;
    jest.isolateModules(() => {
      jest.doMock('react', () => React);
      jest.doMock('../../main/utils/readingScreen', () => ({ HAS_BRIGHTNESS: false }));
      Sheet = require('../../main/components/Reader/ReaderDisplay').ReaderSheet;
    });
    const { words, named, all } = open(
      <Sheet tool="light" theme={themes.light} appTheme={themes.light} onClose={() => {}} onHeight={() => {}} />,
    );
    expect(words().filter(word => word === 'reader_background')).toHaveLength(1);
    expect(words()).not.toContain('reader_light_title');
    expect(named('reader_brightness')).toBeUndefined();
    expect(all({ accessibilityRole: 'radio' })).toHaveLength(8);
  });
});

describe('papers', () => {
  test("are eight, with the app's own chosen at first and the name of the chosen one written out", () => {
    const { all, words } = sheet('light');
    const circles = all({ accessibilityRole: 'radio' });
    expect(circles).toHaveLength(8);
    expect(circles.map(circle => circle.props.accessibilityState.checked)).toEqual([true, ...Array(7).fill(false)]);
    expect(words()).toContain('reader_paper_app');
  });

  test("one choice for the app's light theme, one for its dark ones", () => {
    const day = sheet('light');
    day.press('reader_paper_parchment');
    expect(day.words()).toContain('reader_paper_parchment');
    const night = sheet('light', { appTheme: themes.black, theme: themes.black });
    expect(night.words()).toContain('reader_paper_app');
    night.press('reader_paper_grey');
    expect(getReaderSettings()).toMatchObject({ paperLight: 'parchment', paperDark: 'grey' });
  });
});

describe('font and layout', () => {
  test('the size counts from the moment the slider is moved', () => {
    act(() => {
      patchReaderSettings({ size: 2, customSize: false });
    });
    const { named, words } = text();
    expect(words()).toContain('100%');
    // TalkBack reads the size, not how far the slider is.
    expect(named('screen_preferences_label_font_size').props.accessibilityValue).toEqual({ text: '100%' });
    act(() => {
      named('screen_preferences_label_font_size').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
    });
    expect(getReaderSettings()).toMatchObject({ size: 1.1, customSize: true });
    expect(words()).toContain('110%');
  });

  test('line and paragraph go by steps, say the new value, and stop at their ends', () => {
    const { press, named, words } = text();
    press('reader_text_more(reader_text_line)');
    press('reader_text_more(reader_text_line)');
    press('reader_text_less(reader_text_para)');
    expect(getReaderSettings()).toMatchObject({ line: 1.8, para: 0.8 });
    expect(mockSpoken).toEqual(['1.7', '1.8', '0.8']);
    expect(words()).toEqual(expect.arrayContaining(['1.8', '0.8']));
    act(() => {
      patchReaderSettings({ line: 2.2, para: 0 });
    });
    expect(named('reader_text_more(reader_text_line)').props.disabled).toBe(true);
    expect(named('reader_text_less(reader_text_para)').props.disabled).toBe(true);
    expect(named('reader_text_more(reader_text_para)').props.disabled).toBe(false);
  });

  test('so do the indent, and the letter spacing, which is a percentage', () => {
    const { press, named, words } = text();
    expect(words()).toEqual(expect.arrayContaining(['reader_text_indent', '0.0', 'reader_text_letters', '0%']));
    expect(named('reader_text_less(reader_text_indent)').props.disabled).toBe(true);
    expect(named('reader_text_less(reader_text_letters)').props.disabled).toBe(true);
    press('reader_text_more(reader_text_indent)');
    press('reader_text_more(reader_text_letters)');
    press('reader_text_more(reader_text_letters)');
    expect(getReaderSettings()).toMatchObject({ indent: 0.5, letters: 2 });
    expect(mockSpoken).toEqual(['0.5', '1%', '2%']);
    expect(words()).toEqual(expect.arrayContaining(['0.5', '2%']));
    act(() => {
      patchReaderSettings({ indent: 4, letters: 20 });
    });
    expect(named('reader_text_more(reader_text_indent)').props.disabled).toBe(true);
    expect(named('reader_text_more(reader_text_letters)').props.disabled).toBe(true);
  });

  test('of quick taps each one counts, also before the first is drawn', () => {
    const { named } = text();
    act(() => {
      const more = named('reader_text_more(reader_text_line)').props;
      more.onPress();
      more.onPress();
      const less = named('reader_text_less(reader_text_para)').props;
      for (let taps = 0; taps < 7; taps++) less.onPress();
      const size = named('screen_preferences_label_font_size').props;
      size.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
      size.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
    });
    expect(getReaderSettings()).toMatchObject({ line: 1.8, para: 0, size: 1.2 });
    // Never a value past the end.
    expect(mockSpoken).toEqual(['1.7', '1.8', '0.8', '0.6', '0.4', '0.2', '0.0', '0.0', '0.0']);
  });

  test('Kai is offered only where the page has found one, and stands for a serif elsewhere', () => {
    const faces = chinese => text({ chinese }).segments()[0].options.map(option => option.value);
    expect(faces(null)).toEqual(['system', 'serif', 'file']);
    expect(faces({ serif: true, kai: false })).toEqual(['system', 'serif', 'file']);
    expect(faces({ serif: true, kai: true })).toEqual(['system', 'serif', 'kai', 'file']);
    act(() => {
      patchReaderSettings({ face: 'kai' });
    });
    expect(text().segments()[0].value).toBe('serif');
    expect(text({ chinese: { serif: true, kai: true } }).segments()[0].value).toBe('kai');
  });

  test('without a Chinese serif it says that only Latin letters change', () => {
    const chinese = { serif: false, kai: false };
    expect(text({ chinese }).words()).not.toContain('reader_font_latin_only');
    act(() => {
      patchReaderSettings({ face: 'serif' });
    });
    expect(text({ chinese }).words()).toContain('reader_font_latin_only');
    expect(text().words()).not.toContain('reader_font_latin_only');
    // Before the page has answered nothing is claimed.
    expect(text({ chinese: null }).words()).not.toContain('reader_font_latin_only');
  });

  test('"Imported" looks for the file first, the others count at once', () => {
    const { segments } = text();
    const choose = value => {
      act(() => {
        segments()[0].onChange(value);
      });
      return [getReaderSettings().face, takeFont.mock.calls.length];
    };
    expect(choose('serif')).toEqual(['serif', 0]);
    expect(choose('file')).toEqual(['serif', 1]);
  });

  test('"Reset" puts back font and layout, and nothing else', () => {
    const { all } = sheet('text');
    const reset = () => all({}).find(node => node.type === 'TouchableOpacity' && !node.props.accessibilityLabel);
    expect(reset().props.disabled).toBe(true);
    act(() => {
      patchReaderSettings({ size: 1.4, customSize: true, face: 'serif', margin: 'wide', paperLight: 'green', font: 'file:///x/1.ttf' });
    });
    expect(reset().props.disabled).toBe(false);
    act(() => {
      reset().props.onPress();
    });
    expect(getReaderSettings()).toEqual({ ...DEFAULTS, paperLight: 'green', font: 'file:///x/1.ttf' });
    expect(reset().props.disabled).toBe(true);
    for (const changed of [{ indent: 2 }, { letters: 3 }]) {
      act(() => {
        patchReaderSettings(changed);
      });
      expect(reset().props.disabled).toBe(false);
      act(() => {
        reset().props.onPress();
      });
      expect(getReaderSettings()).toEqual({ ...DEFAULTS, paperLight: 'green', font: 'file:///x/1.ttf' });
    }
  });

  test('at very large text a name stands over its control', () => {
    const rows = () => text().tree.root.findAll(node => node.type === 'View' && [node.props.style].flat(9).some(style => style?.flexDirection === 'column'));
    expect(rows()).toHaveLength(0);
    for (mockTextScale of [1.6, 2]) expect(rows()).toHaveLength(3); // size, font, margins
  });
});

describe('the sheet', () => {
  test('tells its height, closes, and takes the screen reader to its title', async () => {
    jest.useFakeTimers();
    mockScreenReader = true;
    const onHeight = jest.fn();
    const onClose = jest.fn();
    const { all, named } = sheet('text', { onHeight, onClose });
    act(() => all({ onAccessibilityEscape: onClose })[0].props.onLayout({ nativeEvent: { layout: { height: 312 } } }));
    expect(onHeight).toHaveBeenCalledWith(312);
    await act(async () => {});
    expect(mockSpoken).toEqual([]);
    act(() => jest.advanceTimersByTime(300));
    expect(mockSpoken).toEqual(['focus reader_text_title']);
    named('general_close').props.onPress();
    expect(onClose).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  // iOS gives a touch to what lies under a view that is still transparent, so not to the sheet itself.
  test('is held by a view that is there at once, and keeps the second of two quick taps', () => {
    const { tree } = sheet('text');
    const [keeper, ...others] = tree.root.findAll(({ type, props }) => type === 'View' && props.onStartShouldSetResponderCapture);
    expect(others).toEqual([]);
    expect(keeper.props.entering).toBeUndefined();
    expect(keeper.props.children.props.entering).toBeDefined();
  });

  // With all rows it would take a third more of a small phone than it did with five.
  test.each([
    ['in a low window', 640, 1],
    ['at very large text', 800, 2],
  ])('%s it ends in the middle of the indent, and the rest is there to be scrolled to', (_, height, scale) => {
    mockHeight = height;
    mockTextScale = scale;
    const { tree } = sheet('text');
    const scroller = () => tree.root.findByType('ScrollView').props;
    const seen = () => [scroller().style].flat(9).reduce((all, style) => ({ ...all, ...style }), {}).maxHeight;
    expect(seen()).toBe(216);
    const [row] = tree.root.findAll(({ type, props }) => type === 'View' && props.onLayout && !props.entering);
    expect(row.findAllByType('Text')[0].props.children).toBe('reader_text_indent');
    act(() => row.props.onLayout({ nativeEvent: { layout: { x: 0, y: 260, width: 328, height: 60 } } }));
    expect(seen()).toBe(290);
    expect(scroller().scrollEnabled).not.toBe(false);
  });

  test('where there is room for all rows none is cut, nor among the papers', () => {
    const seen = tool => [sheet(tool).tree.root.findByType('ScrollView').props.style].flat(9).filter(Boolean).map(style => style.maxHeight);
    expect(seen('text')).toEqual([undefined]);
    mockHeight = 640;
    expect(seen('light')).toEqual([undefined]);
  });

  test('its title is not cut, and has a line of its own where the text is very large', () => {
    const heading = () => {
      const [title] = sheet('text').all({ accessibilityRole: 'header' });
      return [title.props.numberOfLines, title.parent.props.style.flat(9).some(style => style?.flexDirection === 'column')];
    };
    expect(heading()).toEqual([undefined, false]);
    for (mockTextScale of [1.6, 2]) expect(heading()).toEqual([undefined, true]);
  });
});

test('the panel of a tablet has both', () => {
  const { words, all } = open(
    <ReaderDisplay theme={themes.dark} appTheme={themes.dark} chinese={null} onClose={() => {}} />,
  );
  expect(words()).toEqual(expect.arrayContaining(['reader_display', 'reader_light_title', 'reader_background', 'reader_text_title', 'reader_text_reset']));
  expect(all({ accessibilityRole: 'radio' })).toHaveLength(8);
});
