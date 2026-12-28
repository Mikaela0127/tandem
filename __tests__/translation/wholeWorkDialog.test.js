// "Translate whole work" for a work that the engine cannot read.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { WholeWorkDialog, WholeWorkStrip } from '../../main/screens/translation/WholeWorkPanel';
import { activeRuntime } from '../../main/translation/runtime';
import { workContext } from '../../main/screens/translation/glossaryShared';

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Platform: { OS: 'ios', select: options => options.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('../../main/translation/keys', () => ({}));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext({}) }));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/utils/dialogInsets', () => ({ useDialogInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../main/translation/cacheDb', () => ({ translationCache: async () => ({}) }));
jest.mock('../../main/translation/cache', () => ({
  recentOutputRatios: async () => [],
  translatedChapters: async () => new Set(),
  usageTotals: async () => [],
}));
jest.mock('../../main/translation/configStore', () => ({ loadTranslationSettings: jest.fn() }));
jest.mock('../../main/translation/readerPrefs', () => ({ loadReaderPrefs: async () => ({ monthlyBudget: { USD: 0, CNY: 0 } }) }));
jest.mock('../../main/translation/runtime', () => ({ activeRuntime: jest.fn() }));
jest.mock('../../main/screens/translation/wholeWorkJobs', () => ({ wholeWorkJobs: {}, wishBefore: async () => null }));
jest.mock('../../main/screens/translation/glossaryShared', () => ({ workContext: jest.fn() }));

const t = key => key;
const IDS = ['1', '2'];

let tree;
const textsOf = async element => {
  await act(async () => { tree = create(element); });
  return tree.root.findAllByType('Text').map(({ props }) => props.children);
};
afterEach(() => act(() => tree.unmount()));

// The texts of the dialog for a work in `language`, stored or only on the page of the work.
const shown = async (kind, { stored, listed }) => {
  activeRuntime.mockResolvedValue({
    adapter: { kind },
    config: { id: 'c', presetId: kind === 'deepl' ? 'deepl' : 'openai', model: 'm', instructions: '' },
    limits: { batchSegments: 10, batchChars: 2500 },
    providerId: kind === 'deepl' ? 'deepl' : 'openai',
    providerName: 'P',
    target: 'zh-Hans',
  });
  workContext.mockResolvedValue({ tags: [], title: 'W', fandoms: [], relationships: [], characters: [], language: stored });
  return textsOf(
    <WholeWorkDialog visible onClose={() => {}} workId="7" chapterIds={IDS} words="1,200" language={listed} state={{}} theme={{}} t={t} />,
  );
};

test.each([
  ['stored', { stored: 'Русский' }],
  ['not stored yet', { listed: 'Русский' }],
])('an engine for English cannot be started for a Russian work that is %s', async (_name, work) => {
  const texts = await shown('deepl', work);
  expect(texts).toContain('translation_ask_language');
  expect(texts).not.toContain('whole_work_start');
});

test.each([
  ['openai-compatible', 'Русский'],
  ['deepl', 'English'],
  ['deepl', 'Unknown'],
])('%s can be started for a work listed as %s', async (kind, language) => {
  const texts = await shown(kind, { listed: language });
  expect(texts).toContain('whole_work_start');
  expect(texts).not.toContain('translation_ask_language');
});

test.each([
  ['language', 'translation_ask_language'],
  ['region', 'translation_advice_region'],
])('a translation that is paused for that says so: %s', async (error, text) => {
  const job = { workId: 7, target: 'zh-Hans', state: 'paused', error, chapters: IDS, nextIndex: 0 };
  expect(await textsOf(<WholeWorkStrip workId="7" state={{ job }} theme={{}} t={t} />)).toContain(text);
});
