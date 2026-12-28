// What is remembered of the wishes of authors: the words that a page has shown, and the reader's yes.
import { READER_PREFS_KEY, parseReaderPrefs } from '../../main/translation/readerPrefs';

let mockStore: Map<string, string>;
let mockFull = false;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      if (mockFull) throw new Error('disk full');
      mockStore.set(key, value);
    },
  },
}));

type Answers = typeof import('../../main/translation/wishAnswers');
type Prefs = typeof import('../../main/translation/readerPrefs');
let answers: Answers;
let prefs: Prefs;
function startApp() {
  jest.resetModules();
  answers = require('../../main/translation/wishAnswers');
  prefs = require('../../main/translation/readerPrefs');
}
const asks = async (workId: number | string, found: string | null = null) =>
  answers.wishToAsk(workId, await prefs.loadReaderPrefs(), found);
const stored = () => parseReaderPrefs(mockStore.get(READER_PREFS_KEY) ?? null);

const WORDS = 'Please do not translate this work.';

beforeEach(() => {
  mockStore = new Map([[READER_PREFS_KEY, JSON.stringify({ works: { 7: true }, mode: 'translation' })]]);
  mockFull = false;
  startApp();
});

test('nothing is asked about a work whose author wants nothing', async () => {
  expect(await asks(7)).toBeNull();
  expect(answers.wishToAsk(7, null, null)).toBeNull();
});

test('what the page in front shows comes before what another one has shown', async () => {
  await answers.noteWish(7, 'No reposts or translations!', true);
  expect(await asks(7, WORDS)).toBe(WORDS);
  expect(await asks(7)).toBe('No reposts or translations!');
  expect(await asks(8)).toBeNull();
});

test('what a page has shown is known at once, and after the next start', async () => {
  const storing = answers.noteWish(7, WORDS, true);
  expect(answers.wishToAsk('7', null, null)).toBe(WORDS);
  await storing;
  startApp();
  expect(await asks(7)).toBe(WORDS);
  expect(stored()).toMatchObject({ works: { 7: true }, mode: 'translation' });
});

test('a yes counts at once, for the whole work, and after the next start', async () => {
  await answers.noteWish(7, WORDS, true);
  const storing = answers.sayYes('7', true);
  expect(answers.saidYes(7)).toBe(true);
  expect(answers.wishToAsk(7, null, WORDS)).toBeNull();
  await storing;
  startApp();
  expect(await asks(7, WORDS)).toBeNull();
  expect(await asks(8, WORDS)).toBe(WORDS);
  // Nothing more to ask about, so the words are not kept.
  expect(stored()).toMatchObject({ translateAnyway: { 7: true }, authorWishes: [], works: { 7: true } });
});

test('words that a page shows after the yes ask for nothing and are not kept', async () => {
  await answers.sayYes(7, true);
  startApp();
  await answers.noteWish(7, WORDS, true);
  expect(await asks(7)).toBeNull();
  expect(stored().authorWishes).toEqual([]);
});

test('nothing is stored in incognito mode, and it holds as long as the app runs', async () => {
  const before = mockStore.get(READER_PREFS_KEY);
  await answers.noteWish(7, WORDS, false);
  expect(await asks(7)).toBe(WORDS);
  await answers.sayYes(7, false);
  expect(await asks(7, WORDS)).toBeNull();
  expect(mockStore.get(READER_PREFS_KEY)).toBe(before);
  startApp();
  expect(await asks(7, WORDS)).toBe(WORDS);
});

test('what a page has shown in incognito mode is stored when another shows it outside of it', async () => {
  await answers.noteWish(7, WORDS, false);
  await answers.noteWish(7, WORDS, true);
  expect(stored().authorWishes).toEqual([[7, WORDS]]);
});

test('the same words are not written again', async () => {
  await answers.noteWish(7, WORDS, true);
  mockStore.delete(READER_PREFS_KEY);
  await answers.noteWish(7, WORDS, true);
  expect(mockStore.has(READER_PREFS_KEY)).toBe(false);
});

test('a storage that is full keeps nobody from an answer', async () => {
  mockFull = true;
  await expect(answers.noteWish(7, WORDS, true)).resolves.toBeUndefined();
  await expect(answers.sayYes(7, true)).resolves.toBeUndefined();
  expect(await asks(7, WORDS)).toBeNull();
});

test('the words of the last 300 works are kept, the newest last', async () => {
  for (let id = 1; id <= 301; id++) answers.noteWish(id, WORDS, true);
  await answers.noteWish(2, 'Something else', true);
  const list = stored().authorWishes;
  expect(list).toHaveLength(300);
  expect(list[0]).toEqual([3, WORDS]);
  expect(list[299]).toEqual([2, 'Something else']);
});

test('beyond 5000 works the oldest one is forgotten, but never the one that was switched on now', async () => {
  const works = Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [i + 10, true]));
  mockStore.set(READER_PREFS_KEY, JSON.stringify({ works, translateAnyway: works }));
  const { works: read, translateAnyway } = stored();
  expect(Object.keys(read)).toHaveLength(5000);
  expect([read[10], read[11], read[5010], translateAnyway[10], translateAnyway[5010]]).toEqual([undefined, true, true, undefined, true]);
  await prefs.updateReaderPrefs(p => { p.works[6000] = true; });
  await prefs.updateReaderPrefs(p => { p.works[5] = true; });
  await answers.sayYes(5, true);
  const after = stored();
  expect([after.works[5], after.works[11], after.works[12], after.works[13], after.works[6000]]).toEqual([true, undefined, undefined, true, true]);
  expect([after.translateAnyway[5], after.translateAnyway[11], after.translateAnyway[12]]).toEqual([true, undefined, true]);
  expect(Object.keys(after.works)).toHaveLength(5000);
});

test('only what can be an answer or a sentence is read', () => {
  const read = (more: object) => parseReaderPrefs(JSON.stringify(more));
  expect(read({ translateAnyway: { 7: true, 8: 'yes', x: true, '1e5': true } }).translateAnyway).toEqual({ 7: true });
  expect(read({ translateAnyway: [7], authorWishes: { 7: WORDS } })).toMatchObject({ translateAnyway: {}, authorWishes: [] });
  expect(
    read({ authorWishes: [[7, WORDS], [8, ''], [9, 5], ['10', WORDS], [11, 'x'.repeat(5000)], null, 'x', [12]] }).authorWishes,
  ).toEqual([[7, WORDS]]);
  expect(parseReaderPrefs(null)).toMatchObject({ translateAnyway: {}, authorWishes: [] });
});

test('the switch of a work, as it was turned last in any reader since the app was started', () => {
  expect(answers.switchedOff(7)).toBe(false);
  answers.noteSwitch(7, false);
  expect(answers.switchedOff('7')).toBe(true);
  expect(answers.switchedOff(8)).toBe(false);
  answers.noteSwitch('7', true);
  expect(answers.switchedOff(7)).toBe(false);
  answers.noteSwitch(7, false);
  startApp();
  expect(answers.switchedOff(7)).toBe(false);
});

test('an open reader is told of each work that is switched off', () => {
  const told: number[] = [];
  const close = answers.onSwitchedOff(id => told.push(id));
  answers.noteSwitch(7, true);
  answers.noteSwitch('7', false);
  answers.noteSwitch(8, false);
  close();
  answers.noteSwitch(9, false);
  expect(told).toEqual([7, 8]);
});
