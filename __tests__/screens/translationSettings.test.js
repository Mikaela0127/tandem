// Settings > Translation: what stands beside each service.
import React from 'react';
import { act, create } from 'react-test-renderer';
import TranslationSettingsScreen from '../../main/screens/translation/TranslationSettingsScreen';

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: jest.fn() },
  Platform: { OS: 'ios', select: options => options.default },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Switch: 'Switch',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
const mockT = key => key;
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockT }) }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ addListener: () => () => {}, navigate: jest.fn() }),
  useFocusEffect: effect => require('react').useEffect(effect, [effect]),
}));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext({ currentTheme: {} }) }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('../../main/components/common/BackButton', () => 'BackButton');
jest.mock('../../main/translation/runtime', () => ({ forgetRuntime: jest.fn() }));
jest.mock('../../main/translation/readerPrefs', () => ({
  loadReaderPrefs: async () => ({ costThreshold: { USD: 0.1, CNY: 0.7 }, monthlyBudget: { USD: 0, CNY: 0 } }),
}));
const CONFIGS = [
  { id: 'own with a key', presetId: 'custom', model: 'a' },
  { id: 'own', presetId: 'custom', model: 'b' },
  { id: 'paid with a key', presetId: 'openai', model: 'c' },
  { id: 'paid', presetId: 'openai', model: 'd' },
  { id: 'phone', presetId: 'on-device', model: 'e' },
];
jest.mock('../../main/translation/configStore', () => ({
  loadTranslationSettings: async () => ({ configs: CONFIGS, activeId: 'own', target: 'zh-Hant' }),
}));
const mockHasKey = jest.fn(async ({ id }) => id.endsWith('with a key'));
jest.mock('../../main/translation/keys', () => ({ hasKey: config => mockHasKey(config) }));

test('says of each service whether its key is saved, is missing, or is not needed', async () => {
  let tree;
  await act(async () => { tree = create(<TranslationSettingsScreen />); });
  const said = tree.root
    .findAllByType('Text')
    .map(({ props }) => [props.children].flat().join(''))
    .filter(text => text.includes(' · translation_settings_'));
  expect(said).toEqual([
    'a · translation_settings_key_saved',
    'b · translation_settings_no_key_needed',
    'c · translation_settings_key_saved',
    'd · translation_settings_key_missing',
    'e · translation_settings_no_key_needed',
  ]);
  expect(mockHasKey.mock.calls.map(([{ id }]) => id)).not.toContain('phone');
  act(() => tree.unmount());
});
