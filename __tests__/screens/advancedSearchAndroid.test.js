// The filter form on an Android phone: what its fields ask of the keyboard, and where the focus goes with Enter.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Keyboard, Platform } from 'react-native';
import AdvancedSearchScreen from '../../main/screens/advancedSearch';
import { forgetSearch } from '../../main/utils/currentSearch';

global.IS_REACT_ACT_ENVIRONMENT = true;

// Whether a key of a hardware keyboard was used last, and not a finger.
let mockByKeys;
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Dimensions: { get: () => ({ width: 914, height: 411 }), addEventListener: () => ({ remove: () => {} }) },
  Keyboard: { dismiss: jest.fn() },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  NativeModules: { TabletInput: { focusByKeys: () => mockByKeys } },
  PixelRatio: { getFontScale: () => 1 },
  Platform: { OS: 'android', Version: 36, select: options => options.android ?? options.default },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('react-i18next', () => {
  const { t } = require('../helpers/english');
  return { useTranslation: () => ({ t }) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: async () => {} }));
jest.mock('../../main/components/common/AppModal', () => () => null);
jest.mock('../../main/components/common/CustomDropdown', () => Object.assign(() => null, { Item: () => null }));
jest.mock('../../main/web/other/tagUtils', () => ({ checkTagCanonical: jest.fn() }));
jest.mock('../../main/web/browse/autoComplete', () => ({
  fetchCharacterSuggestions: async () => [],
  fetchFandomSuggestions: async () => [],
  fetchFreeformSuggestions: async () => [],
  fetchRelationshipSuggestions: async () => [],
}));

let tree;
let left;
const fields = () => tree.root.findAllByType('TextInput');
const field = label => fields().find(({ props }) => props.accessibilityLabel === label);
const press = name => {
  const button = tree.root.findAllByType('TouchableOpacity').find(({ props }) => props.accessibilityLabel === name);
  return act(async () => button.props.onPress());
};
const chips = () =>
  tree.root
    .findAllByType('TouchableOpacity')
    .map(({ props }) => props.accessibilityLabel)
    .filter(label => label?.startsWith('Delete '));
// As React Native has it: the field tells of the key, and is left unless it is only to tell.
const enter = async (label, text) => {
  await act(async () => field(label).props.onChangeText(text));
  await act(async () => {
    const { onSubmitEditing, submitBehavior = 'blurAndSubmit' } = field(label).props;
    onSubmitEditing?.({ nativeEvent: { text } });
    if (submitBehavior === 'blurAndSubmit') left();
  });
};

beforeEach(async () => {
  mockByKeys = false;
  Platform.OS = 'android';
  left = jest.fn();
  Keyboard.dismiss.mockReset().mockImplementation(() => left());
  forgetSearch();
  await act(async () => { tree = create(<AdvancedSearchScreen currentTheme={{}} onClose={() => {}} onSearch={() => {}} open />); });
  for (const section of ['Work Info', 'Work Tags', 'Work Tag Exclude', 'Work Stats']) await press(section);
  left.mockClear();
});
afterEach(() => act(() => tree.unmount()));

test('no field of the form is left by Enter itself', () => {
  // Five texts, four fields for tags, four more for those to exclude, and four numbers.
  expect(fields()).toHaveLength(17);
  expect(fields().filter(({ props }) => props.submitBehavior !== 'submit').map(({ props }) => props.accessibilityLabel)).toEqual([]);
});

// Android gives the focus of a field that is left to the first one of the window while keys are used. That is the search
// box over the form, which opens the search page.
test('Enter on a hardware keyboard takes the typed tag, and the field stays ready for the next one', async () => {
  mockByKeys = true;
  await enter('Characters', 'Klein');
  expect(chips()).toEqual(['Delete Klein']);
  expect(field('Characters').props.value).toBe('');
  await enter('Characters', 'Amon');
  expect(chips()).toEqual(['Delete Klein', 'Delete Amon']);
  // Nothing typed, and a field for a text.
  await enter('Characters', '');
  await enter('Title', 'Tea');
  expect(field('Title').props.value).toBe('Tea');
  expect(left).not.toHaveBeenCalled();
});

test('the key of the keyboard on the screen puts that away, as before', async () => {
  await enter('Characters', 'Klein');
  expect(chips()).toEqual(['Delete Klein']);
  expect(left).toHaveBeenCalledTimes(1);
  await enter('Characters', '');
  await enter('Title', 'Tea');
  expect(left).toHaveBeenCalledTimes(3);
});
