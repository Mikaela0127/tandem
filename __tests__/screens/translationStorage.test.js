// Settings > Translation > Stored translations, with the real list of the tags that a provider has declined.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TranslationStorageScreen from '../../main/screens/translation/TranslationStorageScreen';
import { deleteAllTranslations } from '../../main/translation/cache';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: jest.fn() },
  Platform: { OS: 'ios', select: options => options.default },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
const mockT = (key, values) => (values ? `${key} ${Object.values(values)}` : key);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockT }) }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({}),
  useFocusEffect: effect => require('react').useEffect(effect, [effect]),
}));
const mockStored = new Map();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async key => mockStored.get(key) ?? null),
  setItem: jest.fn(async (key, value) => void mockStored.set(key, value)),
}));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext({ currentTheme: {} }) }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('../../main/components/common/BackButton', () => 'BackButton');
jest.mock('../../main/translation/runtime', () => ({}));
jest.mock('../../main/translation/configStore', () => ({}));
jest.mock('../../main/translation/readerPrefs', () => ({}));
jest.mock('../../main/screens/translation/glossaryShared', () => ({}));
jest.mock('../../main/screens/translation/resultTranslation', () => ({ forgetResultTranslations: () => {} }));
jest.mock('../../main/screens/translation/wholeWorkJobs', () => ({ wholeWorkJobs: {} }));
jest.mock('../../main/translation/wholeWork/jobStore', () => ({ listJobs: async () => [] }));
jest.mock('../../main/translation/cacheDb', () => ({ translationCache: async () => ({}) }));
let mockTags = 0;
jest.mock('../../main/translation/cache', () => ({
  ...jest.requireActual('../../main/translation/cache'),
  storageByWork: async () => [],
  tagStorage: async () => ({ tags: mockTags, bytes: mockTags * 10 }),
  resultStorage: async () => ({ texts: 0, bytes: 0 }),
  deleteAllTranslations: jest.fn(async () => { mockTags = 0; }),
}));

const KEY = 'TranslationDeclinedTags';
const EMPTY = 'translation_storage_empty';
const ALL = 'translation_storage_delete_all';
const DECLINED = ['translation_reader_declined', 'translation_storage_tag_count 2'];

let tree;
const open = () => act(async () => { tree = create(<TranslationStorageScreen />); });
const texts = () => tree.root.findAllByType('Text').map(({ props }) => [props.children].flat().join(''));
const button = () =>
  tree.root.findAllByType('TouchableOpacity').find(item => item.findAllByType('Text').some(({ props }) => props.children === ALL));
const deleteAll = async () => {
  await act(async () => button().props.onPress());
  const [, , choices] = Alert.alert.mock.calls.at(-1);
  await act(async () => { choices.find(({ style }) => style === 'destructive').onPress(); });
};

beforeEach(() => {
  mockTags = 0;
  mockStored.clear();
  mockStored.set(KEY, JSON.stringify({ v: 1, tags: [['a', Date.now()], ['b', Date.now()]] }));
});
afterEach(() => act(() => tree.unmount()));

test('tags that were declined can be deleted although no translation is stored', async () => {
  await open();
  expect(texts()).toEqual(expect.arrayContaining([EMPTY, ...DECLINED, ALL]));
  await deleteAll();
  expect(JSON.parse(mockStored.get(KEY)).tags).toEqual([]);
  expect(texts()).toContain(EMPTY);
  expect(texts()).not.toContain(DECLINED[0]);
  expect(button()).toBeUndefined();
});

test('the page waits until the list is written', async () => {
  await open();
  let write;
  AsyncStorage.setItem.mockImplementationOnce((key, value) => new Promise(resolve => {
    write = () => { mockStored.set(key, value); resolve(); };
  }));
  await deleteAll();
  await act(async () => write());
  expect(texts()).not.toContain(DECLINED[0]);
  expect(button()).toBeUndefined();
});

test('beside translations they stand on a card of their own, and go with them', async () => {
  mockTags = 3;
  await open();
  expect(texts()).toEqual(expect.arrayContaining(['translation_storage_tags', ...DECLINED, ALL]));
  expect(texts()).not.toContain(EMPTY);
  await deleteAll();
  expect(deleteAllTranslations).toHaveBeenCalled();
  expect(button()).toBeUndefined();
});

test.each([null, 'not JSON', 'null', '{"v":1,"tags":[]}'])('without such tags there is nothing to delete: %s', async list => {
  if (list === null) mockStored.delete(KEY);
  else mockStored.set(KEY, list);
  await open();
  expect(texts()).toContain(EMPTY);
  expect(button()).toBeUndefined();
});
