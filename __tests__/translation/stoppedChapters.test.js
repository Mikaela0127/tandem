// A chapter whose translation the reader has stopped stays so until they go on: going on costs money.
// The reader's hook with the real session, cache and list of stopped chapters. `startApp` loads all of
// it anew, as after the system has ended the app; what is stored stays.
import { nodeDb } from './helpers/nodeDb';

let mockStore;
let mockStorageFails = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => {
      if (mockStorageFails.read === key) throw new Error('unreadable');
      return mockStore.get(key) ?? null;
    },
    setItem: async (key, value) => {
      if (mockStorageFails.write) throw new Error('disk full');
      mockStore.set(key, value);
    },
  },
}));
jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'android', select: o => o.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: s => s, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  useWindowDimensions: () => ({ width: 400, height: 800 }),
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-native-clipboard/clipboard', () => ({ setString: jest.fn() }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
let mockNavigation; // of the reader whose hook runs
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true, useNavigation: () => mockNavigation, useFocusEffect: () => {} }));
jest.mock('../../main/reader/translationScript', () => ({
  TRANSLATION_SCRIPT_BODY: '',
  translationCommandJs: command => command,
}));
let mockRuntime;
let mockDb;
jest.mock('../../main/translation/runtime', () => ({ activeRuntime: async () => mockRuntime }));
jest.mock('../../main/translation/cacheDb', () => ({ translationCache: async () => mockDb }));
jest.mock('../../main/translation/pricing', () => ({ pricingFor: () => null }));
let mockAsksFrom; // from this many paragraphs on the reader is asked about the cost
jest.mock('../../main/translation/estimate', () => ({
  batchOverheadTokens: () => 0,
  calibratedOutputRatio: () => null,
  estimateChapter: ({ segments }) => segments,
  needsApproval: segments => segments >= mockAsksFrom,
}));
jest.mock('../../main/translation/configStore', () => ({ loadTranslationSettings: async () => ({ activeId: 'c1', configs: [] }) }));
jest.mock('../../main/translation/setup', () => ({ adviceFor: e => ({ key: 'advice', detail: e?.message }) }));
jest.mock('../../main/screens/translation/glossaryShared', () => ({
  glossaryStore: async () => undefined,
  loadGlossary: async () => ({ entries: [], rev: 0 }),
  workContext: async () => ({ tags: [], title: 'Work', fandoms: [], relationships: [], characters: [] }),
}));
jest.mock('../../main/screens/translation/estimateText', () => ({ estimateLines: () => ({ text: 'estimate', notes: [] }) }));
jest.mock('../../main/translation/glossary/candidates', () => ({ nameCandidates: () => [] }));
jest.mock('../../main/translation/attribution', () => ({ providerNeedsGoogleAttribution: () => false }));

const PARAGRAPHS = 6;
const WORK = 7;
const STOPPED = 'translation_reader_stopped';

let sent; // the paragraphs that were sent, in order
let waiting; // requests that are out
let app;
let later = 0;
const realNow = Date.now;

async function startApp() {
  await app?.end();
  jest.resetModules();
  const React = require('react');
  const { act, create } = require('react-test-renderer');
  const { createScheduler } = require('../../main/translation/scheduler');
  const { TranslationError } = require('../../main/translation/providers/types');
  const { useChapterTranslation } = require('../../main/screens/translation/useChapterTranslation');
  const names = require('../../main/storage/chapterIds');
  const { onlyChapterId } = names;

  const scheduler = createScheduler({ limits: { concurrency: 1, rpm: Infinity } });
  const translateBatch = req =>
    new Promise((resolve, reject) => {
      sent.push(...req.segments.map(s => s.text));
      req.signal.addEventListener('abort', () => reject(new TranslationError('aborted')));
      waiting.push(() =>
        resolve({
          translations: new Map(req.segments.map(s => [s.index, `譯${s.text}`])),
          finish: 'complete',
          model: 'm1',
          usage: { inputTokens: 1, outputTokens: 1 },
        }),
      );
    });
  const speak = target => {
    mockRuntime = {
      config: { id: 'c1', model: 'm1', instructions: '' },
      providerName: 'P',
      providerId: 'p',
      adapter: { kind: 'openai-compatible', model: 'm1', translateBatch },
      scheduler,
      limits: { concurrency: 1, batchSegments: 1, batchChars: 2500 },
      target,
    };
  };
  speak('zh-Hans');

  const flush = () =>
    act(async () => {
      for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
    });

  const readers = [];
  const reader = () => {
    const navigation = { navigate: () => {} };
    let hook;
    let renderer = null;
    let props;
    let shown;
    let paragraphs;
    const webViewRef = {
      current: {
        injectJavaScript: command => {
          if (command.key !== hook.key) return;
          if (command.cmd === 'init') shown = new Map();
          if (command.cmd === 'init') hook.onMessage({ type: 'tr:segments', key: command.key, segments: paragraphs });
          if (command.cmd === 'apply') command.items.forEach(({ seg, text }) => shown.set(seg, text));
        },
      },
    };
    function Reader(all) {
      mockNavigation = navigation;
      hook = { ...useChapterTranslation(all), key: all.chapterKey };
      return React.createElement(React.Fragment, null, hook.button, hook.overlay);
    }
    const t = key => key;
    const still = { webViewRef, workId: WORK, workTitle: 'Work', workDAO: {}, theme: {}, t };
    const render = async more => {
      props = { ...props, ...more };
      const element = React.createElement(Reader, { ...still, ...props });
      await act(async () => {
        if (renderer) renderer.update(element);
        else renderer = create(element);
      });
      await flush();
    };
    const labels = () =>
      renderer.root.findAll(n => n.type === 'TouchableOpacity' && n.props.hitSlop).flatMap(n =>
        n.findAll(c => c.type === 'Text').map(c => ({ label: c.props.children, press: n.props.onPress })),
      );
    const one = {
      async open(chapterID, { incognito = false, count = PARAGRAPHS, silent = false } = {}) {
        // A page that has not sent its list yet.
        paragraphs = silent ? undefined : Array.from({ length: count }, (_, seg) => ({ seg, text: `${chapterID}/${seg}.`, kind: 'body' }));
        await render({ chapterID, chapterKey: `${WORK}:${chapterID}`, isIncognitoMode: incognito });
        await act(async () => hook.onPageReady());
        await flush();
      },
      incognito: (on = true) => render({ isIncognitoMode: on }),
      // The page is loaded again.
      async reload() {
        await act(async () => hook.onPageReady());
        await flush();
      },
      async close() {
        await act(async () => renderer?.unmount());
        renderer = null;
        props = undefined;
      },
      async tap(label) {
        // Not in one go with what came before (SHEET_GUARD_MS).
        later += 1000;
        const found = labels().find(l => l.label === label);
        if (!found) throw new Error(`${label} is not offered, only ${labels().map(l => l.label)}`);
        await act(async () => found.press());
        await flush();
      },
      async toggle() {
        await act(async () => hook.keys[0].run());
        await flush();
      },
      async menu(label) {
        const items = [].concat(hook.menu.props.children).flat();
        await act(async () => items.find(item => item?.key === label).props.onPress());
        await flush();
      },
      async say(message) {
        await act(async () => hook.onMessage({ ...message, key: hook.key }));
        await flush();
      },
      line: () => renderer.root.findAll(n => n.type === 'Text' && n.props.numberOfLines === 2).map(n => n.props.children)[0],
      shown: () => shown,
    };
    readers.push(one);
    return one;
  };

  app = {
    ...reader(),
    // A second one, over the first.
    reader,
    names: { ...names, only: onlyChapterId(WORK) },
    speak,
    // The next `n` requests are answered.
    async answer(n = 1) {
      for (let i = 0; i < n && waiting.length; i++) {
        waiting.shift()();
        await flush();
      }
    },
    async end() {
      for (const one of readers) await one.close();
      scheduler.dispose();
      waiting = [];
    },
  };
}

const STORED = 'TranslationStopped';
const list = () => JSON.parse(mockStore.get(STORED) ?? '[]');

// Two of six paragraphs are translated, then the reader stops.
async function stopAtTwo(chapterID, options) {
  await app.open(chapterID, options);
  await app.answer(2);
  await app.tap('translation_reader_stop');
  waiting = [];
  expect(app.line()).toBe(STOPPED);
  sent = [];
}

async function expectStopped(done = 2) {
  expect(sent).toEqual([]);
  expect(app.line()).toBe(STOPPED);
  expect(app.shown().size).toBe(done);
}

const finish = () => app.answer(100);

// The translation of the whole work, which is a decision of its own, has done the chapter.
async function wholeWork(chapterID) {
  const { chapterKey, segmentHash, writeTranslations } = require('../../main/translation/cache');
  await writeTranslations(
    mockDb,
    chapterKey(WORK, chapterID, 'zh-Hans'),
    Array.from({ length: PARAGRAPHS }, (_, seg) => ({ segIndex: seg, hash: segmentHash(`${chapterID}/${seg}.`), translation: 'x' })),
    { providerId: 'p', model: 'm1', promptVersion: 1, now: 1 },
  );
}

beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.IS_REACT_NATIVE_TEST_ENVIRONMENT = true;
});

beforeEach(async () => {
  mockStore = new Map([['TranslationReaderPrefs', JSON.stringify({ works: { [WORK]: true } })]]);
  mockStorageFails = {};
  mockAsksFrom = Infinity;
  mockDb = nodeDb();
  sent = [];
  waiting = [];
  Date.now = () => realNow() + later;
  await startApp();
  await require('../../main/translation/cache').migrateCache(mockDb);
});

afterEach(async () => {
  await app.end();
  app = null;
  Date.now = realNow;
});

const ways = [
  ['the next chapter and back', async (id, options) => {
    await app.open(12, options);
    await finish();
    sent = [];
    await app.open(id, options);
  }],
  ['closing the reader and opening it again', async (id, options) => {
    await app.close();
    await app.open(id, options);
  }],
];
const restart = ['a new start of the app', async (id, options) => {
  await startApp();
  await app.open(id, options);
}];

describe('a chapter that the reader has stopped', () => {
  it.each([...ways, restart])('stays stopped after %s', async (_, away) => {
    await stopAtTwo(11);
    // Not only when the chapter is left: the system can end the app any time.
    expect(list()).toEqual(['7:11:zh-Hans']);
    await away(11);
    await expectStopped();

    await app.tap('translation_reader_resume');
    await finish();
    expect(sent.sort()).toEqual(['11/2.', '11/3.', '11/4.', '11/5.']);
    expect(app.line()).toBeUndefined();
  });

  it.each([...ways, restart])('goes on by itself after %s once they have continued', async (_, away) => {
    await stopAtTwo(11);
    await away(11);
    await app.tap('translation_reader_resume');
    await app.answer(1);
    waiting = [];
    await away(11);
    expect(app.line()).toBe('translation_reader_progress');
    expect(list()).toEqual([]);
  });

  it.each([...ways, restart])('counts "Not now" about the cost as stopped after %s', async (_, away) => {
    mockAsksFrom = 1;
    await app.open(11);
    await app.tap('translation_estimate_not_now');
    await away(11);
    await expectStopped(0);
    // The question comes again before anything is sent.
    await app.tap('translation_reader_resume');
    expect(sent).toEqual([]);
    await app.tap('translation_estimate_translate');
    await finish();
    expect(sent).toHaveLength(PARAGRAPHS);
  });

  it('goes on when translation is switched off and on in it, and stays so', async () => {
    await stopAtTwo(11);
    await startApp();
    await app.open(11);
    await app.toggle();
    await app.toggle();
    expect(app.line()).toBe('translation_reader_progress');
    expect(list()).toEqual([]);
    await startApp();
    await app.open(11);
    expect(app.line()).toBe('translation_reader_progress');
  });

  it('stays stopped when the app ends before the page has sent its text', async () => {
    await stopAtTwo(11);
    await startApp();
    await app.open(11, { silent: true });
    await startApp();
    await app.open(11);
    await expectStopped();
  });

  it('stays stopped when translation is switched on in it once, and it is stopped again', async () => {
    await stopAtTwo(11);
    await app.toggle();
    await app.toggle();
    await app.tap('translation_reader_stop');
    waiting = [];
    sent = [];
    await app.reload();
    await expectStopped();
  });

  it('stays stopped when translation is switched off and on in another chapter', async () => {
    await stopAtTwo(11);
    await app.toggle();
    await app.open(12);
    await app.toggle();
    await finish();
    sent = [];
    await app.open(11);
    await expectStopped();
  });

  it('stays stopped when one of its paragraphs is translated again', async () => {
    await stopAtTwo(11);
    await startApp();
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 0 });
    await finish();
    expect(sent).toEqual(['11/0.']);
    sent = [];
    await startApp();
    await app.open(11);
    await expectStopped();
  });

  it('is forgotten when all of it is translated', async () => {
    await stopAtTwo(11);
    await app.close();
    await wholeWork(11);
    await app.open(11);
    expect(app.line()).toBeUndefined();
    expect(list()).toEqual([]);
    // Nor is it stopped in the next language that is chosen here.
    app.speak('zh-Hant');
    await app.reload();
    expect(app.line()).toBe('translation_reader_progress');
    expect(list()).toEqual([]);
  });

  it('has a paragraph translated again when the rest came with the whole work', async () => {
    await stopAtTwo(11);
    await app.close();
    await wholeWork(11);
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 0 });
    await finish();
    expect(sent).toEqual(['11/0.']);
    expect(app.line()).toBeUndefined();
    expect(list()).toEqual([]);
  });

  // The chapter is loaded again too when the reader chooses another model.
  it.each([...ways, restart, ['a page that is loaded again', () => app.reload()]])(
    'stays stopped after %s while the question about translating it again is not answered',
    async (_, away) => {
      await stopAtTwo(11);
      // All six would cost too much; the four that are left would not.
      mockAsksFrom = 5;
      await app.menu('translation_reader_retranslate_chapter');
      expect(app.line()).toBeUndefined();
      await away(11);
      await expectStopped();
    },
  );

  it('goes on after a yes to translating it again', async () => {
    await stopAtTwo(11);
    mockAsksFrom = 5;
    await app.menu('translation_reader_retranslate_chapter');
    await app.tap('translation_estimate_translate');
    expect(list()).toEqual([]);
    await finish();
    expect(sent).toHaveLength(PARAGRAPHS);
  });

  it('is stopped in the language it was read in', async () => {
    await stopAtTwo(11);
    await app.close();
    app.speak('zh-Hant');
    await app.open(11);
    expect(app.line()).toBe('translation_reader_progress');
  });

  it('stays stopped in another language that is chosen while it is open, and after that', async () => {
    await stopAtTwo(11);
    app.speak('zh-Hant');
    await app.reload();
    await expectStopped(0);
    await startApp();
    app.speak('zh-Hant');
    await app.open(11);
    await expectStopped(0);
  });

  it('is known by the id that it gets with the second chapter of the work', async () => {
    const { only, keepName } = app.names;
    await stopAtTwo(only);
    await app.close();
    keepName(WORK, 71);
    // The same text: what is stored is shown.
    await app.open(71);
    expect(sent).toEqual([]);
    expect(app.line()).toBe(STOPPED);

    const { renameStopped } = require('../../main/translation/stoppedChapters');
    await renameStopped(WORK, only, 71);
    await startApp();
    await app.open(71);
    expect(sent).toEqual([]);
    expect(app.line()).toBe(STOPPED);
  });

  // As its translation is (lookupChapter in cache.ts).
  it('is known when the library has it as the only chapter again, restored from an older backup', async () => {
    const { only } = app.names;
    await app.close();
    const { moveChapter } = require('../../main/translation/cache');
    const { renameStopped } = require('../../main/translation/stoppedChapters');
    await stopAtTwo(only);
    await app.close();
    await moveChapter(mockDb, WORK, only, 71);
    await renameStopped(WORK, only, 71);
    await startApp();
    await app.open(only);
    await expectStopped();

    // And the stop ends under both ids.
    await app.tap('translation_reader_resume');
    await finish();
    expect(list()).toEqual([]);
  });

  it('is as the reader has said last, under the old id or the new one', async () => {
    const { only, keepName } = app.names;
    const { isStopped, renameStopped, setStopped, stopName } = require('../../main/translation/stoppedChapters');
    const [old, now] = [only, 71].map(id => stopName(WORK, id, 'zh-Hans'));
    // Not stored: from incognito mode.
    await setStopped(old, true, false);
    keepName(WORK, 71);
    expect(isStopped([], now)).toBe(true);
    // An open reader goes on with the old id.
    await setStopped(old, true, true);
    expect(list()).toEqual([now]);
    await setStopped(now, false, true);
    expect([isStopped(list(), old), isStopped(list(), now), list()]).toEqual([false, false, []]);
    await setStopped(old, true, true);
    expect([isStopped(list(), old), isStopped(list(), now), list()]).toEqual([true, true, [now]]);
    await renameStopped(WORK, only, 71);
    expect(list()).toEqual([now]);
  });

  it('is found before the list knows its new id, and also when its ids are text', async () => {
    await stopAtTwo(app.names.only);
    await startApp();
    app.names.keepName(WORK, 71);
    const { isStopped, setStopped, stopName } = require('../../main/translation/stoppedChapters');
    expect(isStopped(list(), stopName(String(WORK), '71', 'zh-Hans'))).toBe(true);
    await setStopped(stopName(String(WORK), '71', 'zh-Hans'), false, true);
    expect(list()).toEqual([]);
  });

  it('does not stop the only chapter of another work, nor another language', async () => {
    const { isStopped, setStopped, stopName } = require('../../main/translation/stoppedChapters');
    await setStopped(stopName(WORK, 71, 'zh-Hans'), true, true);
    const { only } = app.names;
    expect(isStopped(list(), stopName(WORK, only, 'zh-Hans'))).toBe(true);
    expect(isStopped(list(), stopName(WORK, only, 'zh-Hant'))).toBe(false);
    expect(isStopped(list(), stopName(8, -8, 'zh-Hans'))).toBe(false);
    expect(isStopped(list(), stopName(WORK, 72, 'zh-Hans'))).toBe(false);
  });
});

// A link can open the work again over the reader, and there the same chapter.
describe('a chapter that is open twice', () => {
  it('is stopped in both', async () => {
    await app.open(11);
    await app.answer(1);
    const over = app.reader();
    await over.open(11);
    await over.tap('translation_reader_stop');
    sent = [];
    await finish();
    expect(sent).toEqual([]);
    expect([over.line(), app.line()]).toEqual([STOPPED, STOPPED]);
    expect(list()).toEqual(['7:11:zh-Hans']);
  });

  it('is stopped in both, also where paragraphs of a stopped one are translated again', async () => {
    await stopAtTwo(11);
    await app.say({ type: 'tr:stale', seg: 0 });
    await app.say({ type: 'tr:stale', seg: 1 });
    const over = app.reader();
    await over.open(11);
    await over.tap('translation_reader_resume');
    await over.tap('translation_reader_stop');
    expect(sent).toEqual(['11/0.']);
    await finish();
    expect(sent).toEqual(['11/0.']);
    expect([over.line(), app.line()]).toEqual([STOPPED, STOPPED]);
  });

  it('is not stopped with another one', async () => {
    await app.open(11);
    const over = app.reader();
    await over.open(12);
    await over.tap('translation_reader_stop');
    sent = [];
    await finish();
    expect(sent).toHaveLength(PARAGRAPHS - 1);
    expect(app.line()).toBeUndefined();
  });

  it('is stopped also over a page that translates nothing', async () => {
    mockStore.set('TranslationReaderPrefs', '{}');
    await app.open(12);
    const over = app.reader();
    await over.open(11);
    await over.toggle();
    await over.tap('translation_reader_stop');
    expect(over.line()).toBe(STOPPED);
    expect(list()).toEqual(['7:11:zh-Hans']);
  });

  it('goes on with a paragraph that was asked for while another stopped one is opened over it', async () => {
    await stopAtTwo(12);
    await stopAtTwo(11);
    await app.say({ type: 'tr:stale', seg: 0 });
    await app.reader().open(12);
    expect(app.line()).toBe('translation_reader_progress');
  });

  it('stays stopped by a "Not now" in the lower one, also when the upper one has gone on before', async () => {
    mockAsksFrom = 5;
    await app.open(11);
    await app.tap('translation_estimate_not_now');
    const over = app.reader();
    await over.open(11);
    await over.tap('translation_reader_resume');
    await over.tap('translation_estimate_translate');
    await app.answer(2);
    await over.close();
    await finish();
    await app.tap('translation_reader_resume');
    await app.tap('translation_estimate_not_now');
    expect(list()).toEqual(['7:11:zh-Hans']);
    await app.close();
    sent = [];
    await app.open(11);
    await expectStopped(3);
  });

  it('goes on in the one where the reader goes on', async () => {
    await stopAtTwo(11);
    const over = app.reader();
    await over.open(11);
    await over.tap('translation_reader_resume');
    await finish();
    expect(sent.sort()).toEqual(['11/2.', '11/3.', '11/4.', '11/5.']);
    expect(over.line()).toBeUndefined();
    expect(list()).toEqual([]);
  });

  it('goes on there also when the page of the lower one, which stays stopped, is loaded again', async () => {
    await stopAtTwo(11);
    const over = app.reader();
    await over.open(11);
    await over.tap('translation_reader_resume');
    await app.reload();
    expect([over.line(), app.line()]).toEqual(['translation_reader_progress', STOPPED]);
  });
});

describe('a stop that is not stored', () => {
  it('is stored when the chapter is opened outside incognito mode, and says that it is stopped', async () => {
    await stopAtTwo(11, { incognito: true });
    await app.close();
    await app.open(11);
    await expectStopped();
    await startApp();
    await app.open(11);
    await expectStopped();
  });

  it('is stored when the chapter is opened again and the storage works again', async () => {
    mockStorageFails = { write: true };
    await stopAtTwo(11);
    mockStorageFails = {};
    await app.close();
    await app.open(11);
    await expectStopped();
    await startApp();
    await app.open(11);
    await expectStopped();
  });
});

describe('in incognito mode', () => {
  const incognito = { incognito: true };

  it.each(ways)('a stopped chapter stays stopped after %s, and nothing is stored', async (_, away) => {
    await stopAtTwo(11, incognito);
    await away(11, incognito);
    await expectStopped();
    expect(mockStore.has(STORED)).toBe(false);
  });

  it('a stop from before holds, and what is done here is not stored', async () => {
    await stopAtTwo(11);
    await startApp();
    await app.open(11, incognito);
    await expectStopped();
    await app.tap('translation_reader_resume');
    await app.close();
    await app.open(11, incognito);
    expect(app.line()).toBe('translation_reader_progress');
    expect(list()).toEqual(['7:11:zh-Hans']);
  });

  it('"Not now" is stored once it is switched off, also when it was said before', async () => {
    mockAsksFrom = 5;
    await app.open(11, incognito);
    await app.tap('translation_estimate_not_now');
    await app.incognito(false);
    await app.tap('translation_reader_resume');
    await app.tap('translation_estimate_not_now');
    expect(list()).toEqual(['7:11:zh-Hans']);
  });

  it('nothing is stored while it is not known yet whether it is on', async () => {
    await stopAtTwo(11, { incognito: null });
    expect(mockStore.has(STORED)).toBe(false);
  });

  it('nothing is stored when it is switched on while the chapter is open', async () => {
    await app.open(11);
    await app.answer(1);
    await app.incognito();
    await app.tap('translation_reader_stop');
    expect(app.line()).toBe(STOPPED);
    expect(mockStore.has(STORED)).toBe(false);
  });
});

describe('a list that fails', () => {
  it.each([
    ['cannot be read', () => { mockStorageFails = { read: STORED }; }],
    ['is cut off', () => mockStore.set(STORED, '["7:11:zh-Hans"')],
    ['is something else', () => mockStore.set(STORED, '{"7:11:zh-Hans": 1}')],
    ['has something else in it', () => mockStore.set(STORED, '[null, 7, "7:11", {}]')],
  ])('keeps no chapter from being translated when it %s', async (_, spoil) => {
    spoil();
    await app.open(11);
    await finish();
    expect(sent).toHaveLength(PARAGRAPHS);
  });

  it('takes the next stop also when it is cut off', async () => {
    mockStore.set(STORED, '["7:12:zh-Hans"');
    await stopAtTwo(11);
    expect(list()).toEqual(['7:11:zh-Hans']);
  });

  it('still holds as long as the app runs when it cannot be written', async () => {
    await app.open(11);
    await app.answer(2);
    mockStorageFails = { write: true };
    await app.tap('translation_reader_stop');
    waiting = [];
    sent = [];
    await app.close();
    await app.open(11);
    await expectStopped();
    await app.tap('translation_reader_resume');
    await finish();
    expect(sent).toHaveLength(4);
  });

  it('loses no other chapter when it cannot be read for a moment', async () => {
    await stopAtTwo(11);
    await app.close();
    const { setStopped, stopName } = require('../../main/translation/stoppedChapters');
    mockStorageFails = { read: STORED };
    await setStopped(stopName(WORK, 12, 'zh-Hans'), true, true);
    mockStorageFails = {};
    expect(list()).toEqual(['7:11:zh-Hans']);
  });
});

it('keeps the last 500 chapters', async () => {
  const { setStopped, stopName } = require('../../main/translation/stoppedChapters');
  for (let id = 1; id <= 500; id++) setStopped(stopName(WORK, id, 'zh-Hans'), true, true);
  // Stopped once more: it is the newest then.
  setStopped(stopName(WORK, 1, 'zh-Hans'), true, true);
  await setStopped(stopName(WORK, 501, 'zh-Hans'), true, true);
  expect(list()).toHaveLength(500);
  expect(list()[0]).toBe('7:3:zh-Hans');
  expect(list().slice(-2)).toEqual(['7:1:zh-Hans', '7:501:zh-Hans']);
});
