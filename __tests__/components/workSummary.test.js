// The summary on a work's page: closed to a few lines, with a button that opens it.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { WorkDescription } from '../../main/components/WorkScreen/DescriptionComponent';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: options => options.ios ?? options.default },
  StyleSheet: { create: styles => styles, flatten: style => Object.assign({}, ...[style].flat(Infinity)) },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  Extrapolation: { CLAMP: 'clamp' },
  interpolate: () => 1,
  runOnJS: run => run,
  useAnimatedStyle: style => style(),
  useSharedValue: value => require('react').useRef({ value }).current,
  withTiming: value => value,
}));
jest.mock('react-native-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-i18next', () => {
  const { t } = require('../helpers/english');
  return { useTranslation: () => ({ t }) };
});
jest.mock('../../main/components/common/HtmlTextRenderer', () => 'HtmlTextRenderer');

const { StyleSheet } = require('react-native');
const THEME = { textColor: '#111', primaryColor: '#840', backgroundColor: '#ffffff' };
const WORK = { description: 'A lamp, a market and a tram.', descriptionHTML: '<p>A lamp, a market and a tram.</p>' };

let tree;
const draw = props =>
  act(() => {
    tree = create(<WorkDescription work={WORK} currentTheme={THEME} jsonSettings={{}} {...props} />);
  });
const styleOf = node => StyleSheet.flatten(node.props.style) ?? {};
const measured = height =>
  act(() => {
    const measurer = tree.root.findAllByType('View').find(({ props }) => props.onLayout);
    measurer.props.onLayout({ nativeEvent: { layout: { height } } });
  });
// The box that is as high as what shows of the summary.
const box = () => tree.root.findAllByType('AnimatedView')[0];
const button = () => tree.root.findAllByType('TouchableOpacity')[0];

afterEach(() => act(() => tree.unmount()));

test.each([
  ['as plain text', {}, 'Text'],
  ['with its formatting', { jsonSettings: { preferHtml: true } }, 'HtmlTextRenderer'],
  ['translated', { translation: 'Eine Lampe, ein Markt.' }, 'Text'],
])('the closed box does not limit the height of the summary itself, %s: iOS would cut its last line off instead of wrapping it', (_, props, type) => {
  draw(props);
  measured(300);
  expect(styleOf(box())).toMatchObject({ height: 110, overflow: 'hidden' });
  let node = box().findByType(type);
  const between = [];
  while ((node = node.parent) !== box()) between.push(styleOf(node));
  // Out of the flow a view is as high as its content, and it still has to be as wide as the box.
  expect(between).toContainEqual(expect.objectContaining({ position: 'absolute', top: 0, left: 0, right: 0 }));
  expect(between.some(style => 'bottom' in style || 'height' in style || 'maxHeight' in style)).toBe(false);
});

test('a summary that fits takes only its own height and has no button', () => {
  draw();
  measured(32);
  expect(styleOf(box()).height).toBe(32);
  expect(button()).toBeUndefined();
});

test('the button opens the whole of a longer one', () => {
  draw();
  measured(300);
  expect(button().props.accessibilityLabel).toBe('Show full summary');
  act(() => button().props.onPress());
  expect(button().props.accessibilityLabel).toBe('Show less of the summary');
  expect(styleOf(box()).height).toBe(300);
});
