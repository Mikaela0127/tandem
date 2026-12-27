// The text settings in Preferences: shown, stored, and seen at once in the sample.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { pick } from '@react-native-documents/picker';
import { DEFAULTS, getReaderSettings, loadReaderSettings, patchReaderSettings } from '../../main/reader/readerSettings';
import PreferencesScreen from '../../main/screens/more/Preferences';
import { themes } from '../../main/utils/themes';
import { cascade } from '../helpers/cascade';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockInjected = [];
const mockStored = {};
jest.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {} },
  Alert: { alert: () => {} },
  Dimensions: { get: () => ({ width: 360, height: 800 }), addEventListener: () => ({ remove: () => {} }) },
  PixelRatio: { getFontScale: () => 1 },
  Platform: { OS: 'android', select: options => options.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Switch: 'Switch',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  useWindowDimensions: () => ({ width: 360, height: 800 }),
  View: 'View',
}));
jest.mock('react-native-webview', () => {
  const { useImperativeHandle } = jest.requireActual('react');
  const Page = 'Page';
  return {
    WebView: ({ ref, ...props }) => {
      useImperativeHandle(ref, () => ({ injectJavaScript: js => mockInjected.push(js) }), []);
      return <Page {...props} />;
    },
  };
});
let mockThere;
jest.mock('react-native-fs', () => ({ DocumentDirectoryPath: '/d', CachesDirectoryPath: '/c', exists: async () => mockThere }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async () => JSON.stringify(mockStored),
  mergeItem: async (_key, changes) => void Object.assign(mockStored, JSON.parse(changes)),
}));
jest.mock('@react-native-community/slider', () => 'Slider');
jest.mock('@react-native-documents/picker', () => ({
  errorCodes: { OPERATION_CANCELED: 'cancelled' },
  isErrorWithCode: error => 'code' in error,
  pick: jest.fn(async () => { throw Object.assign(new Error('x'), { code: 'cancelled' }); }),
}));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: () => {}, setOptions: () => {} }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key, i18n: { language: 'en' } }) }));
jest.mock('../../main/components/common/BackButton', () => () => null);
jest.mock('../../main/components/common/CustomDropdown', () => Object.assign(() => null, { Item: () => null }));
jest.mock('../../main/components/common/Segmented', () => 'Segmented');
jest.mock('../../main/storage/categories', () => ({
  categoryName: name => name,
  DEFAULT_CATEGORY: 'default',
  loadCategories: async () => [],
}));
jest.mock('../../main/storage/LanguageManager', () => ({ availableLanguages: [], changeLanguage: async () => {} }));
jest.mock('../../main/utils/FlagUtils', () => ({ getFlagImage: () => null }));
// With what is stored at that time: the schedule reads the network from there.
const mockSchedules = [];
jest.mock('../../main/web/updater', () => ({
  setup: async minutes => void mockSchedules.push([minutes, mockStored.updateRestriction]),
}));

const row = {};
const dao = { getSettings: async () => ({ ...row }), updateSettings: async changes => void Object.assign(row, changes) };
let tree;
const open = async () => {
  await loadReaderSettings(dao);
  await patchReaderSettings({ ...DEFAULTS, size: 1.4, customSize: true });
  const params = { currentTheme: themes.light, settingsDAO: dao, theme: 'light', viewMode: 'full' };
  await act(async () => { tree = create(<PreferencesScreen route={{ params }} />); });
};
const the = (type, name) => tree.root.findAll(node => node.type === type && node.props.accessibilityLabel === name)[0]?.props;
const slider = () => tree.root.findAllByType('Slider')[0]?.props;
const flip = (name, value) => act(async () => the('Switch', name).onValueChange(value));

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockInjected.length = 0;
  mockSchedules.length = 0;
  mockThere = true;
  Object.keys(mockStored).forEach(key => delete mockStored[key]);
  await open();
});
afterEach(async () => {
  await act(async () => tree.unmount());
  console.log.mockRestore();
});

test('the size: the sample has it from the start and follows it, and it is stored', async () => {
  const sample = tree.root.findByType('Page').props;
  expect(sample.source.html).toContain('font-size: 1.4em');
  await act(async () => sample.onLoadEnd());
  await act(async () => slider().onValueChange(1.7000000476837158));
  expect([getReaderSettings().size, slider().value, row.fontSize]).toEqual([1.7, 1.7, 1.7]);
  expect(mockInjected.at(-1)).toContain('font-size: 1.7em');
  // Off means the system's size, whatever the slider had.
  await flip('screen_preferences_setting_custom_size', false);
  expect([slider(), row.useCustomSize]).toEqual([undefined, false]);
  expect(mockInjected.at(-1)).toContain('font-size: 1em');
});

test('the sample shows the first-line indent and the letter spacing, in its quotation too', async () => {
  const sample = tree.root.findByType('Page').props;
  await act(async () => sample.onLoadEnd());
  await act(async () => patchReaderSettings({ indent: 2, letters: 10 }));
  const [, css] = JSON.parse(mockInjected.at(-1).match(/^\s*\}\)\((\[.*\])\);$/m)[1]);
  const look = cascade(sample.source.html.match(/<body>(.*)<\/body>/s)[1], css);
  const shown = name => ['h1', 'p', 'blockquote > p'].map(which => look(`#workskin ${which}`, name));
  expect(shown('text-indent')).toEqual([undefined, '2em', '2em']);
  expect(shown('letter-spacing')).toEqual(['0.1em', '0.1em', '0.1em']);
});

// Android goes on by the schedule that it has until it is given another.
test('another frequency or network for the library check reaches the system', async () => {
  const choose = (name, value) =>
    act(async () => tree.root.findAll(node => node.props.accessibilityLabel === name)[0].props.onValueChange(value));
  await choose('screen_preferences_label_check_frequency', 720);
  await choose('screen_preferences_label_network_restriction', 1);
  await choose('screen_preferences_label_check_frequency', -1);
  expect(mockSchedules).toEqual([[720, undefined], [720, [1]], [-1, [1]]]);
});

const IMPORTED = { font: 'file:///x/Library/Caches/mine.ttf', fontFamily: 'Mine' };
test.each([
  ['has been chosen yet', {}],
  ['is there any more', IMPORTED],
])('a font of one’s own: where no file %s, the switch asks for one, and stays off without', async (_, font) => {
  mockThere = false;
  await act(async () => patchReaderSettings({ ...font, face: 'serif' }));
  await flip('screen_preferences_setting_custom_font', true);
  expect(pick).toHaveBeenCalledTimes(1);
  expect([the('Switch', 'screen_preferences_setting_custom_font').value, getReaderSettings().face]).toEqual([false, 'serif']);
});

test('a font of one’s own: the switch brings the row, and that asks for a file each time', async () => {
  const rows = () =>
    tree.root.findAll(node => node.type === 'TouchableOpacity' && String(node.props.accessibilityLabel).startsWith('screen_preferences_label_font'));
  expect(rows()).toHaveLength(0);
  await act(async () => patchReaderSettings(IMPORTED));
  await flip('screen_preferences_setting_custom_font', true);
  expect(pick).not.toHaveBeenCalled();
  expect(getReaderSettings().face).toBe('file');
  for (const times of [1, 2]) {
    await act(async () => rows()[0].props.onPress());
    expect(pick).toHaveBeenCalledTimes(times);
  }
});

test('a font of one’s own, switched off again, leaves the one that was chosen in the reader', async () => {
  await act(async () => patchReaderSettings({ ...IMPORTED, face: 'serif' }));
  await flip('screen_preferences_setting_custom_font', true);
  expect(getReaderSettings().face).toBe('file');
  await flip('screen_preferences_setting_custom_font', false);
  expect([the('Switch', 'screen_preferences_setting_custom_font').value, getReaderSettings().face]).toEqual([false, 'serif']);
});

test.each([
  ['screen_preferences_setting_side_taps', 'sideTaps', 'readerSideTaps'],
  ['screen_preferences_setting_keep_on', 'keepOn', 'readerKeepOn'],
])('%s is on until it is switched off, for the next start too', async (name, setting, stored) => {
  expect(the('Switch', name).value).toBe(true);
  await flip(name, false);
  expect([the('Switch', name).value, getReaderSettings()[setting], mockStored[stored]]).toEqual([false, false, false]);
});
