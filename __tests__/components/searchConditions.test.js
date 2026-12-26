// The line of conditions on Browse: how many of its pills stand on two lines.
import React from 'react';
import { act, create } from 'react-test-renderer';
import SearchConditions, { pillsThatFit } from '../../main/components/Library/SearchConditions';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Platform: { select: options => options.default },
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-i18next', () => {
  const { t } = require('../helpers/english');
  return { useTranslation: () => ({ t }) };
});

test.each([
  // [widths, width of the counter, room, how many fit]; 8 points between two pills
  ['none', [], 40, 300, 0],
  ['one', [135], 40, 300, 1],
  ['two lines of two', [145, 145, 145, 145], 40, 300, 4],
  ['so little to spare that a rounding could make it three', [146, 146, 146, 146], 40, 300, 2],
  ['a line of short ones and a long one', [60, 60, 60, 60, 135, 135], 40, 300, 6],
  ['one too many: the counter needs a place, too', [145, 145, 145, 145, 60], 40, 300, 3],
  ['the counter finds room after the last', [145, 145, 145, 90, 60, 60], 40, 300, 4],
  ['a pill as wide as a line', [300, 300, 300], 40, 300, 1],
  ['no room at all', [50, 50, 50], 40, 0, 1],
])('fit: %s', (_name, widths, counter, room, count) => {
  expect(pillsThatFit(widths, counter, room)).toBe(count);
});

describe('drawn', () => {
  let room;
  let tree;
  const condition = (text, excluded = false) => ({ key: text, text, excluded });
  const draw = conditions => (
    <SearchConditions conditions={conditions} onRemove={() => {}} onMore={() => {}} theme={{}} />
  );
  // 10 points for each letter; the row has the room.
  const createNodeMock = ({ type, props }) => ({
    measure: report => {
      const texts = type === 'TouchableOpacity' ? React.Children.toArray(props.children)[0].props.children : null;
      report(0, 0, texts ? texts.length * 10 : room);
    },
  });
  const shown = () => tree.root.findAllByType('Text').map(({ props }) => props.children);
  const show = async conditions => {
    await act(async () => {
      if (tree) tree.update(draw(conditions));
      else tree = create(draw(conditions), { createNodeMock });
    });
  };
  const turn = async width => {
    room = width;
    const row = tree.root.findAll(({ props }) => props.onLayout)[0];
    await act(async () => row.props.onLayout({ nativeEvent: { layout: { width } } }));
  };
  const tags = ['ten letter', 'ten more l', 'and ten mo', 'the fourth', 'and a last'].map(text => condition(text));
  beforeEach(() => {
    room = 210;
    tree = undefined;
  });

  test('is measured anew for other conditions and another width', async () => {
    await show(tags);
    expect(shown()).toEqual(['ten letter', 'ten more l', 'and ten mo', '+2']);
    await show(tags.slice(1));
    expect(shown()).toEqual(['ten more l', 'and ten mo', 'the fourth', 'and a last']);
    await show(tags);
    await turn(500);
    expect(shown()).toEqual(tags.map(({ text }) => text));
    await turn(210);
    expect(shown()).toHaveLength(4);
  });

  test('an excluded tag says so', async () => {
    await show([condition('Angst', true)]);
    expect(shown()).toEqual(['Exclude: Angst']);
  });
});
