// "Delete all translations" and the tags that a provider has declined, with the real translator.
const mockStored = new Map();
jest.mock('react-native', () => ({ Platform: { select: () => ({}) }, StyleSheet: { create: styles => styles }, Text: 'Text' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async key => mockStored.get(key) ?? null),
  setItem: jest.fn(async (key, value) => void mockStored.set(key, value)),
}));
jest.mock('react-i18next', () => ({}));
jest.mock('../../main/translation/runtime', () => ({ activeRuntime: async () => mockRuntime }));
jest.mock('../../main/translation/cacheDb', () => ({ translationCache: async () => mockDb }));
jest.mock('../../main/translation/configStore', () => ({}));
jest.mock('../../main/translation/readerPrefs', () => ({ loadReaderPrefs: async () => ({ translateTags: true }) }));
jest.mock('../../main/screens/translation/glossaryShared', () => ({}));

const KEY = 'TranslationDeclinedTags';
// Nothing is stored in it.
const mockDb = { executeSql: async () => [{ rows: { length: 0 } }] };
const ask = jest.fn();
const mockRuntime = {
  target: 'zh-Hans',
  adapter: { kind: 'openai-compatible', model: 'a-model' },
  scheduler: { submit: ({ sourceChars }) => (ask(sourceChars), new Promise(() => {})), state: () => ({ status: 'running' }) },
  limits: { batchSegments: 20, batchChars: 2000 },
  providerId: 'a-provider',
  config: {},
};

// Each start of the app has modules of its own.
const startApp = () => {
  jest.resetModules();
  return require('../../main/screens/translation/tagTranslation');
};
const settled = () => new Promise(resolve => setTimeout(resolve, 80));
const declinedTags = () => JSON.parse(mockStored.get(KEY)).tags;

beforeEach(() => {
  const { segmentHash } = jest.requireActual('../../main/translation/cache');
  const name = ['a-provider', 'a-model', segmentHash(''), 'zh-Hans', '', 'Tea'].join('\u0001');
  mockStored.set(KEY, JSON.stringify({ v: 1, tags: [[name, Date.now()]] }));
  ask.mockClear();
});

test('a tag that was declined before the app was started is not asked for', async () => {
  startApp().tagTranslator().translate({ tags: ['Tea'] });
  await settled();
  expect(ask).not.toHaveBeenCalled();
});

test('it goes with all translations, though no tag was asked for since the start', async () => {
  const app = startApp();
  app.forgetTagTranslations();
  await settled();
  expect(declinedTags()).toEqual([]);
  app.tagTranslator().translate({ tags: ['Tea'] });
  await settled();
  expect(ask).toHaveBeenCalledTimes(1);
});

test('and while the list is just being read for the first tags', async () => {
  const app = startApp();
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  let read;
  AsyncStorage.getItem.mockImplementationOnce(key => new Promise(resolve => { read = () => resolve(mockStored.get(key)); }));
  const old = mockStored.get(KEY);
  app.tagTranslator().translate({ tags: ['Tea'] });
  await settled();
  app.forgetTagTranslations();
  mockStored.set(KEY, old);
  read();
  await settled();
  expect(ask).toHaveBeenCalledTimes(1);
});
