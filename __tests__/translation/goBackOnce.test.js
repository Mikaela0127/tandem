// What saves or deletes goes back by itself. A reader who went back before it was done stays on
// the page they went to.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import GlossaryEditScreen from '../../main/screens/translation/GlossaryEditScreen';
import TranslationSetupScreen from '../../main/screens/translation/TranslationSetupScreen';

jest.mock('react-native', () => {
  const styles = { create: given => given, hairlineWidth: 1, flatten: given => given };
  return {
    ActivityIndicator: 'ActivityIndicator',
    Alert: { alert: jest.fn() },
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
    Linking: {},
    PixelRatio: { getFontScale: () => 1 },
    Platform: { OS: 'android', select: options => options.android ?? options.default },
    ScrollView: 'ScrollView',
    Share: {},
    StyleSheet: styles,
    Switch: 'Switch',
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
let mockPages;
jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  const navigation = { goBack: () => mockPages.pop(), isFocused: () => mockPages.length === 3 };
  return {
    useFocusEffect: effect => useEffect(effect, [effect]),
    useIsFocused: () => true,
    useNavigation: () => navigation,
    useRoute: () => ({ params: { id: 1 } }),
  };
});
jest.mock('react-i18next', () => {
  const t = key => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('@react-native-clipboard/clipboard', () => ({}));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext({ currentTheme: {} }) }));
jest.mock('../../main/screens/translation/common', () => ({
  Button: 'Button',
  Header: 'Header',
  Message: 'Message',
  RadioRow: 'RadioRow',
  SectionTitle: 'SectionTitle',
  styles: {},
}));
jest.mock('../../main/translation/appDeps', () => ({ baseDeps: () => ({}) }));
jest.mock('../../main/translation/configStore', () => ({
  loadTranslationSettings: async () => ({
    target: 'zh-Hans',
    activeId: 'c1',
    configs: [{ id: 'c1', presetId: 'deepseek', model: 'deepseek-chat' }],
  }),
  newConfigId: () => 'c2',
  saveProviderConfig: () => mockWork(),
  setTargetLang: async () => {},
}));
jest.mock('../../main/translation/glossary/importer', () => ({}));
jest.mock('../../main/translation/keys', () => ({ bindingFor: () => 'b', hasKey: async () => true, readKey: async () => null }));
jest.mock('../../main/translation/providers/onDevice', () => ({}));
jest.mock('../../main/translation/runtime', () => ({ forgetRuntime: () => {} }));
jest.mock('../../main/screens/translation/glossaryShared', () => ({
  glossaryStore: async () => ({
    getGlossary: async () => ({ id: 1, name: 'Names', scope: 'global' }),
    listEntries: async () => [],
    deleteGlossary: () => mockWork(),
  }),
}));
jest.mock('../../main/utils/inAppBrowser', () => ({}));
jest.mock('../../main/utils/keyCommands', () => ({ useKeyCommands: () => {} }));
jest.mock('../../main/utils/shareFrom', () => ({}));
jest.mock('../../main/utils/useBack', () => ({ useBack: () => {} }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));

let mockWork;
const press = (tree, title) => tree.root.findAllByType('Button').find(({ props }) => props.title === title).props.onPress();

describe.each([
  ['a translation service saved', () => <TranslationSetupScreen route={{ params: { configId: 'c1' } }} />, tree => press(tree, 'translation_save')],
  ['a glossary deleted', () => <GlossaryEditScreen />, tree => {
    press(tree, 'glossary_delete');
    Alert.alert.mock.lastCall[2][1].onPress();
  }],
])('%s', (_name, page, start) => {
  test.each([[false, ['Main', 'Settings']], [true, ['Main', 'Settings']]])('leads back once (gone back before: %s)', async (left, stays) => {
    mockPages = ['Main', 'Settings', 'Page'];
    let done;
    mockWork = () => new Promise(resolve => { done = resolve; });
    let tree;
    await act(async () => { tree = create(page()); });
    await act(async () => { start(tree); });
    expect(mockPages).toHaveLength(3);
    if (left) mockPages.pop();
    await act(async () => done());
    expect(mockPages).toEqual(stays);
    act(() => tree.unmount());
  });
});
