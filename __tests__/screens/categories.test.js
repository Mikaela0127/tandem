// The category screen: the default category is always there, once, and cannot be deleted.
import React from 'react';
import { act, create } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CategoryScreen from '../../main/screens/more/CategoryScreen';

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Platform: { select: options => options.default },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('../../main/components/common/BackButton', () => 'BackButton');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const libraryDAO = { renameCollection: jest.fn(async () => true), deleteCollection: jest.fn(async () => true) };
let tree;
const press = label =>
  act(async () => tree.root.findByProps({ accessibilityLabel: label }).props.onPress());
const names = () =>
  tree.root
    .findAllByType('TouchableOpacity')
    .map(button => button.props.accessibilityLabel ?? '')
    .filter(label => label.startsWith('general_edit '))
    .map(label => label.slice('general_edit '.length));

beforeEach(async () => {
  jest.clearAllMocks();
  AsyncStorage.getItem.mockResolvedValue(JSON.stringify(['default', 'Winter']));
  await act(async () => {
    tree = create(<CategoryScreen route={{ params: { currentTheme: {}, libraryDAO } }} />);
  });
});
afterEach(() => act(() => tree.unmount()));

test('lists the default category once, without a delete button', () => {
  expect(names()).toEqual(['Default', 'Winter']);
  expect(tree.root.findAllByProps({ accessibilityLabel: 'general_delete Default' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ accessibilityLabel: 'general_delete Winter' })).toHaveLength(1);
});

test('renaming the default category moves its works and leaves it empty', async () => {
  await press('general_edit Default');
  act(() => tree.root.findByType('TextInput').props.onChangeText('Autumn'));
  await press('general_save');
  expect(libraryDAO.renameCollection).toHaveBeenCalledWith('Default', 'Autumn');
  expect(names()).toEqual(['Default', 'Autumn', 'Winter']);
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('Categories', JSON.stringify(['Default', 'Autumn', 'Winter']));
});

test('the default category cannot be renamed to its own old spelling', async () => {
  await press('general_edit Default');
  act(() => tree.root.findByType('TextInput').props.onChangeText(' default '));
  await press('general_save');
  expect(libraryDAO.renameCollection).not.toHaveBeenCalled();
  expect(names()).toEqual(['Default', 'Winter']);
});
