import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AccessibilityInfo, Platform } from 'react-native';
import AccessibleSlider from '../../main/components/common/AccessibleSlider';
import en from '../../languages/en.json';
import { fourSquareText } from '../../main/utils/fourSquare';
import { useScreenReader } from '../../main/utils/accessibility';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: { flatten: style => style },
  View: 'View',
  AccessibilityInfo: { addEventListener: jest.fn(), isScreenReaderEnabled: jest.fn() },
}));
jest.mock('@react-native-community/slider', () => 'Slider');
jest.mock('react-native-vector-icons/MaterialIcons', () => ({}));
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => ({}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const t = key => {
  if (!(key in en)) throw new Error(`no text for ${key}`);
  return en[key];
};

describe('fourSquareText', () => {
  test('says the four symbols', () => {
    const work = { rating: 'Mature', category: 'F/F, M/M', warningStatus: 'Yes', currentChapter: 2, totalChapters: '?' };
    expect(fourSquareText(work, t)).toBe('Mature, Multi, Has archive warnings, In progress');
  });

  test('says that no warnings apply, and leaves out a missing category', () => {
    const work = { rating: 'General Audiences', category: 'None', warnings: ['No Archive Warnings Apply'], isCompleted: true };
    expect(fourSquareText(work, t)).toBe('General Audiences, No Archive Warnings Apply, Complete');
  });

  test('does not promise anything about a work that says nothing', () => {
    expect(fourSquareText({}, t)).toBe('Not Rated, Warnings unknown');
  });
});

describe('AccessibleSlider', () => {
  const render = onStep => {
    let tree;
    act(() => {
      tree = renderer.create(
        <AccessibleSlider accessibilityLabel="Place" valueText="40%" onStep={onStep} style={{ flex: 1, height: 32 }} value={0.4} />,
      );
    });
    return tree.root;
  };
  const action = actionName => ({ nativeEvent: { actionName } });

  test('takes the swipes of VoiceOver on a view of its own on iOS', () => {
    const onStep = jest.fn();
    const root = render(onStep);
    const view = root.findByType('View');
    view.props.onAccessibilityAction(action('increment'));
    view.props.onAccessibilityAction(action('decrement'));
    view.props.onAccessibilityAction(action('activate'));
    expect(onStep.mock.calls).toEqual([[1], [-1]]);
    expect(view.props).toMatchObject({
      accessible: true,
      accessibilityRole: 'adjustable',
      accessibilityLabel: 'Place',
      accessibilityValue: { text: '40%' },
      style: { flex: 1, height: 32 },
    });
    // The library would drop them.
    const slider = root.findByType('Slider');
    expect(slider.props).toEqual({ value: 0.4, style: { height: 32 } });
  });

  test('leaves the slider to TalkBack on Android', () => {
    Platform.OS = 'android';
    const root = render(jest.fn());
    Platform.OS = 'ios';
    expect(root.findAllByType('View')).toEqual([]);
    expect(root.findByType('Slider').props).toEqual({ value: 0.4, accessibilityLabel: 'Place', style: { flex: 1, height: 32 } });
  });
});

test('useScreenReader follows the screen reader', async () => {
  let change;
  const remove = jest.fn();
  AccessibilityInfo.addEventListener.mockImplementation((_, listener) => {
    change = listener;
    return { remove };
  });
  AccessibilityInfo.isScreenReaderEnabled.mockResolvedValue(true);
  const seen = [];
  const Probe = () => {
    seen.push(useScreenReader());
    return null;
  };
  let tree;
  await act(async () => {
    tree = renderer.create(<Probe />);
  });
  expect(seen.at(-1)).toBe(true);
  act(() => change(false));
  expect(seen.at(-1)).toBe(false);
  act(() => tree.unmount());
  expect(remove).toHaveBeenCalled();
});
