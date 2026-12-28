// A work whose author asks for no translation, or for no use of AI: the reader is asked once, and nothing is
// sent before the yes, however a translation starts. The reader's hook with the real session, cache, stored
// work and preferences, as in stoppedChapters.test.js; `startApp` loads all of it anew.
import { nodeDb } from './helpers/nodeDb';

let mockStore;
let mockFull = false;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockStore.get(key) ?? null,
    setItem: async (key, value) => {
      if (mockFull) throw new Error('disk full');
      mockStore.set(key, value);
    },
  },
}));
let mockSystem;
const mockSay = jest.fn();
jest.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibilityWithOptions: (...args) => mockSay(...args) },
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: mockSystem, select: o => o.default },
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
const mockToast = jest.fn();
jest.mock('react-native-toast-message', () => ({ show: (...args) => mockToast(...args) }));
let mockReader; // whose hook runs
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => !mockReader.covered,
  useNavigation: () => mockReader.navigation,
  useFocusEffect: effect => { mockReader.comesBack = effect; },
}));
jest.mock('../../main/reader/translationScript', () => ({ TRANSLATION_SCRIPT_BODY: '', translationCommandJs: command => command }));
jest.mock('../../main/storage/Database', () => ({ database: { open: async () => { throw new Error('no glossaries here'); } } }));
let mockRuntime;
let mockDb;
jest.mock('../../main/translation/runtime', () => ({
  activeRuntime: async () => {
    if (mockRuntime instanceof Error) throw mockRuntime;
    return mockRuntime;
  },
}));
jest.mock('../../main/translation/cacheDb', () => ({ translationCache: async () => mockDb }));
jest.mock('../../main/translation/pricing', () => ({ pricingFor: () => null }));
let mockAsksFrom; // from this many paragraphs on the reader is asked about the cost
jest.mock('../../main/translation/estimate', () => ({
  batchOverheadTokens: () => 0,
  calibratedOutputRatio: () => null,
  estimateChapter: ({ segments }) => segments,
  needsApproval: segments => segments >= mockAsksFrom,
}));
jest.mock('../../main/translation/configStore', () => ({
  loadTranslationSettings: async () => ({ activeId: 'c1', configs: [mockRuntime.config], target: mockRuntime.target }),
}));
jest.mock('../../main/translation/setup', () => ({ adviceFor: e => ({ key: 'advice', detail: e?.message }) }));
jest.mock('../../main/screens/translation/estimateText', () => ({ estimateLines: () => ({ text: 'estimate', notes: [] }) }));
jest.mock('../../main/translation/glossary/candidates', () => ({ nameCandidates: () => [] }));

const PARAGRAPHS = 6;
const WORK = 7;
const PREFS = 'TranslationReaderPrefs';
const WORDS = 'Please do not translate my works.';
const ASKS = `translation_wish_ask ${WORDS}`;
const YES = 'translation_wish_yes';
const NO = 'translation_wish_no';
const NOTES = `<p>Thank you for reading! ${WORDS}</p>`;

let sent; // the paragraphs that were sent, in order
let context; // what the provider was told about the work
let waiting; // requests that are out
let work; // as the library has it
let app;
let later = 0;
const realNow = Date.now;

const pageOf = (id, notes) =>
  `<html><body><div id="workskin">${
    notes ? `<div class="notes module"><blockquote class="userstuff">${notes}</blockquote></div>` : ''
  }<div class="userstuff"><p>${id}/0.</p><p>Do not translate this, he said.</p></div></div></body></html>`;

async function startApp() {
  await app?.end();
  jest.resetModules();
  const React = require('react');
  const { act, create } = require('react-test-renderer');
  const { createScheduler } = require('../../main/translation/scheduler');
  const { TranslationError } = require('../../main/translation/providers/types');
  const { useChapterTranslation } = require('../../main/screens/translation/useChapterTranslation');

  const scheduler = createScheduler({ limits: { concurrency: 1, rpm: Infinity } });
  const translateBatch = req =>
    new Promise((resolve, reject) => {
      sent.push(...req.segments.map(s => s.text));
      context.push(req.work);
      req.signal.addEventListener('abort', () => reject(new TranslationError('aborted')));
      waiting.push(refused => {
        if (refused) reject(new TranslationError(refused));
        else resolve({
          translations: new Map(req.segments.map(s => [s.index, `譯${s.text}`])),
          finish: 'complete',
          model: 'm1',
          usage: { inputTokens: 1, outputTokens: 1 },
        });
      });
    });
  const setUp = ({ model = 'm1', target = 'zh-Hans', kind = 'openai-compatible' } = {}) => {
    mockRuntime = {
      config: { id: 'c1', model, instructions: '' },
      providerName: 'P',
      providerId: 'p',
      adapter: { kind, model, translateBatch },
      scheduler,
      limits: { concurrency: 1, batchSegments: 1, batchChars: 2500 },
      target,
    };
  };
  setUp();

  const flush = () =>
    act(async () => {
      for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
    });

  const readers = [];
  const reader = () => {
    // The same while the chapters change, also when the page is made anew.
    const one = { navigation: { navigate: () => {} } };
    let hook;
    let renderer = null;
    let props;
    let shown = new Map();
    let starts = 0;
    let paragraphs;
    const webViewRef = {
      current: {
        injectJavaScript: command => {
          if (command.key !== hook.key) return;
          if (command.cmd === 'init') shown = new Map();
          if (command.cmd === 'init') starts += 1;
          if (command.cmd === 'init') hook.onMessage({ type: 'tr:segments', key: command.key, segments: paragraphs });
          if (command.cmd === 'apply') command.items.forEach(({ seg, text }) => shown.set(seg, text));
          if (command.cmd === 'clear') shown = new Map();
        },
      },
    };
    function Reader(all) {
      mockReader = one;
      hook = { ...useChapterTranslation(all), key: all.chapterKey };
      return React.createElement(React.Fragment, null, hook.button, hook.overlay);
    }
    const t = (key, values) => (values?.words ? `${key} ${values.words}` : key);
    const still = { webViewRef, workId: WORK, workTitle: 'Work', workDAO: { get: async () => work }, theme: {}, t };
    const render = async more => {
      props = { ...props, ...more };
      const element = React.createElement(Reader, { ...still, ...props });
      await act(async () => {
        if (renderer) renderer.update(element);
        else renderer = create(element);
      });
      await flush();
    };
    const texts = node => node.findAll(c => c.type === 'Text').map(c => c.props.children);
    const press = async (type, label) => {
      const found = renderer.root.findAll(n => n.type === type && texts(n).includes(label));
      if (!found.length) throw new Error(`${label} is not offered, only ${renderer.root.findAll(n => n.type === type).flatMap(texts)}`);
      await act(async () => found[0].props.onPress());
      await flush();
    };
    Object.assign(one, {
      async open(chapterID, { incognito = false, notes = null, covered = false, ...more } = {}) {
        one.covered = covered;
        paragraphs = Array.from({ length: PARAGRAPHS }, (_, seg) => ({ seg, text: `${chapterID}/${seg}.`, kind: 'body' }));
        await render({ chapterID, chapterKey: `${WORK}:${chapterID}`, html: pageOf(chapterID, notes), isIncognitoMode: incognito, ...more });
        await act(async () => hook.onPageReady());
        await flush();
      },
      incognito: on => render({ isIncognitoMode: on }),
      // The language of the app.
      speak: () => render({ t: (key, values) => t(key, values) }),
      async reload() {
        await act(async () => hook.onPageReady());
        await flush();
      },
      // From another screen that was over it.
      async back() {
        one.covered = false;
        await render();
        await act(async () => { one.comesBack(); });
        await flush();
      },
      async close() {
        await act(async () => renderer?.unmount());
        renderer = null;
        props = undefined;
      },
      async tap(label) {
        later += 1000;
        await press('TouchableOpacity', label);
      },
      // Twice, so fast that the second one meets what the first has brought.
      async tapTwice(first, second) {
        later += 1000;
        const now = Date.now();
        Date.now = () => now + 100;
        try {
          await press('TouchableOpacity', first);
          await press('TouchableOpacity', second);
        } finally {
          Date.now = () => realNow() + later;
        }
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
      // The question that stands, about the wish or about the cost.
      question: () => renderer.root.findAll(n => n.type === 'ScrollView' && n.props.bounces === false).flatMap(texts)[0],
      line: () => renderer.root.findAll(n => n.type === 'Text' && n.props.numberOfLines === 2).map(n => n.props.children)[0],
      // What TalkBack reads when it comes.
      live: () => renderer.root.findAll(n => n.type === 'View' && n.props.accessibilityLiveRegion === 'polite').flatMap(texts),
      shown: () => [...shown.keys()].sort().join(''),
      starts: () => starts,
      isOn: () => hook.button.props.accessibilityState.selected,
    });
    readers.push(one);
    return one;
  };

  app = {
    ...reader(),
    reader,
    setUp,
    // Every request is answered, also those that go out then.
    async answer() {
      while (waiting.length) {
        waiting.shift()();
        await flush();
      }
    },
    // The one that is out.
    async refuse(kind) {
      waiting.shift()(kind);
      await flush();
    },
    async end() {
      for (const one of readers) await one.close();
      scheduler.dispose();
      waiting = [];
    },
  };
}

const prefs = () => JSON.parse(mockStore.get(PREFS) ?? '{}');
const all = (chapterID, from = 0) => Array.from({ length: PARAGRAPHS - from }, (_, i) => `${chapterID}/${i + from}.`);

// What another day has translated of a chapter.
async function translated(chapterID, segs = PARAGRAPHS, promptVersion = 1) {
  const { chapterKey, segmentHash, writeTranslations } = require('../../main/translation/cache');
  await writeTranslations(
    mockDb,
    chapterKey(WORK, chapterID, 'zh-Hans'),
    Array.from({ length: segs }, (_, seg) => ({ segIndex: seg, hash: segmentHash(`${chapterID}/${seg}.`), translation: 'x' })),
    { providerId: 'p', model: 'm1', promptVersion, now: 1 },
  );
}

async function expectAsked(reader = app) {
  expect(reader.question()).toBe(ASKS);
  expect(sent).toEqual([]);
}

beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.IS_REACT_NATIVE_TEST_ENVIRONMENT = true;
});

beforeEach(async () => {
  mockStore = new Map([[PREFS, JSON.stringify({ works: { [WORK]: true } })]]);
  mockFull = false;
  mockSystem = 'android';
  mockSay.mockClear();
  mockAsksFrom = Infinity;
  mockDb = nodeDb();
  mockToast.mockClear();
  work = { title: 'Work', tags: ['Fluff', WORDS], description: 'A story.', descriptionHTML: '<p>A story.</p>', language: 'English' };
  sent = [];
  context = [];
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

describe('nothing is sent before the yes', () => {
  it.each([
    ['the tags', () => {}, {}],
    ['the summary', () => { work = { ...work, tags: [], descriptionHTML: `<p>A story.</p><p>${WORDS}</p>` }; }, {}],
    ['a summary without its HTML', () => { work = { ...work, tags: [], descriptionHTML: '', description: `A story. ${WORDS}` }; }, {}],
    ['the notes of the chapter', () => { work = { ...work, tags: [] }; }, { notes: NOTES }],
    ['the notes of a work that is not in the library', () => { work = null; }, { notes: NOTES }],
  ])('where the author says it in %s', async (_, write, page) => {
    write();
    await app.open(11, page);
    await expectAsked();
    await app.tap(YES);
    await app.answer();
    expect(sent).toEqual(all(11));
    expect(app.question()).toBeUndefined();
    expect(app.shown()).toBe('012345');
  });

  // Each brings the reader to the point where the rest of a chapter would go out.
  it.each([
    ['the chapter is opened', () => app.open(11)],
    ['translation is switched on', async () => {
      mockStore.set(PREFS, '{}');
      await app.open(11);
      expect(app.question()).toBeUndefined();
      await app.toggle();
    }],
    ['it is switched on in the menu', async () => {
      mockStore.set(PREFS, '{}');
      await app.open(11);
      await app.menu('translation_reader_turn_on');
    }],
    ['the page is loaded again', async () => {
      await app.open(11);
      await app.reload();
    }],
    ['the app speaks another language', async () => {
      await app.open(11);
      await app.speak();
    }],
    ['another model is chosen in the settings', async () => {
      await app.open(11);
      app.setUp({ model: 'm2' });
      await app.back();
    }],
    ['another language is chosen there', async () => {
      await app.open(11);
      app.setUp({ target: 'zh-Hant' });
      await app.back();
    }],
    ['a start has failed, and the reader comes back from the settings', async () => {
      mockRuntime = new Error('no key');
      await app.open(11);
      app.setUp();
      await app.back();
    }],
    ['the next chapter is opened', async () => {
      await app.open(11);
      await app.open(12);
      await app.open(11);
    }],
    ['the reader is opened again', async () => {
      await app.open(11);
      await app.close();
      await app.open(11);
    }],
    ['the app is started again', async () => {
      await app.open(11);
      await startApp();
      await app.open(11);
    }],
    ['the whole chapter is to be translated again', async () => {
      await translated(11);
      await app.open(11);
      expect(app.question()).toBeUndefined();
      await app.menu('translation_reader_retranslate_chapter');
    }],
    ['what an older version has translated is to be brought up to date', async () => {
      await translated(11, PARAGRAPHS, 0);
      await app.open(11);
      expect(app.question()).toBeUndefined();
      await app.menu('translation_reader_update_stale');
    }],
    ['a stopped chapter goes on', async () => {
      const { setStopped, stopName } = require('../../main/translation/stoppedChapters');
      await setStopped(stopName(WORK, 11, 'zh-Hans'), true, true);
      await app.open(11);
      expect(app.line()).toBe('translation_reader_stopped');
      expect(app.question()).toBeUndefined();
      await app.tap('translation_reader_resume');
    }],
  ])('when %s', async (_, come) => {
    await come();
    await expectAsked();
    // Also not from what the page says by itself.
    await app.say({ type: 'tr:visible', first: 3, last: 4 });
    await app.say({ type: 'tr:retry', seg: 2 });
    await expectAsked();
    await app.tap(YES);
    await app.answer();
    expect(sent.sort()).toEqual(all(11));
    expect(app.question()).toBeUndefined();
    expect(app.line()).toBeUndefined();
    // Nor is it asked again, or sent again.
    await app.reload();
    await app.open(12);
    expect(app.question()).toBeUndefined();
    expect(app.line()).toBe('translation_reader_progress');
  });

  it.each([
    ['is translated again', { type: 'tr:stale', seg: 2 }],
    ['is translated again from its sheet', async () => {
      await app.say({ type: 'tr:longpress', seg: 2 });
      await app.tap('translation_reader_para_retranslate');
    }],
  ])('when one paragraph of a translated chapter %s', async (_, ask) => {
    await translated(11);
    await app.open(11);
    expect(app.question()).toBeUndefined();
    if (typeof ask === 'function') await ask();
    else await app.say(ask);
    await expectAsked();
    await app.say({ type: 'tr:stale', seg: 2 });
    await app.say({ type: 'tr:stale', seg: 4 });
    await expectAsked();
    await app.tap(YES);
    await app.answer();
    expect(sent.sort()).toEqual(['11/2.', '11/4.']);
    expect(app.question()).toBeUndefined();
    sent = [];
    await app.say({ type: 'tr:stale', seg: 2 });
    expect(sent).toEqual(['11/2.']);
  });

  it('when a paragraph is asked for while the chapter waits: the yes is for both', async () => {
    await translated(11, 2);
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 0 });
    await expectAsked();
    await app.tap(YES);
    await app.answer();
    expect(sent.sort()).toEqual(['11/0.', ...all(11, 2)]);
  });

  it('and a paragraph of a stopped chapter goes alone after it', async () => {
    await translated(11, 2);
    const { setStopped, stopName } = require('../../main/translation/stoppedChapters');
    await setStopped(stopName(WORK, 11, 'zh-Hans'), true, true);
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 1 });
    await expectAsked();
    await app.tap(YES);
    await app.answer();
    expect(sent).toEqual(['11/1.']);
    expect(app.line()).toBe('translation_reader_stopped');
  });

  it('and a paragraph of a chapter that the reader has left stays behind', async () => {
    await translated(11);
    await translated(12);
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 1 });
    await expectAsked();
    await app.open(12);
    expect(app.question()).toBeUndefined();
    await app.say({ type: 'tr:stale', seg: 4 });
    await expectAsked();
    await app.tap(YES);
    await app.answer();
    expect(sent).toEqual(['12/4.']);
  });

  it('nor is what the author has written told to the provider', async () => {
    await app.open(11, { notes: NOTES });
    await app.tap(YES);
    expect(context[0]).toEqual({
      title: 'Work', fandoms: [], relationships: [], characters: [], rating: undefined,
    });
  });
});

describe('the question about the cost', () => {
  beforeEach(() => { mockAsksFrom = 1; });

  it('comes after it, not in its place', async () => {
    await app.open(11);
    await expectAsked();
    await app.tap(YES);
    expect(app.question()).toBe('estimate');
    expect(sent).toEqual([]);
    await app.tap('translation_estimate_translate');
    await app.answer();
    expect(sent).toEqual(all(11));
    // In the next chapter only that one comes.
    await app.open(12);
    expect(app.question()).toBe('estimate');
  });

  it('is not answered by a second tap on the yes', async () => {
    await app.open(11);
    await app.tapTwice(YES, 'translation_estimate_translate');
    expect(app.question()).toBe('estimate');
    expect(sent).toEqual([]);
  });

  it('is not answered by a second tap on "Continue"', async () => {
    work = { ...work, tags: [] };
    await app.open(11);
    await app.tap('translation_estimate_not_now');
    await app.tapTwice('translation_reader_resume', 'translation_estimate_translate');
    expect(app.question()).toBe('estimate');
    expect(sent).toEqual([]);
    await app.tap('translation_estimate_translate');
    await app.answer();
    expect(sent).toEqual(all(11));
  });

  it('can still be answered with "Not now"', async () => {
    await app.open(11);
    await app.tap(YES);
    await app.tap('translation_estimate_not_now');
    expect(app.line()).toBe('translation_reader_stopped');
    expect(sent).toEqual([]);
    await app.tap('translation_reader_resume');
    expect(app.question()).toBe('estimate');
  });

  it('does not hold up a paragraph that was asked for before', async () => {
    await translated(11, 2);
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 0 });
    await app.tap(YES);
    await app.answer();
    expect(sent).toEqual(['11/0.']);
    expect(app.question()).toBe('estimate');
  });
});

it('is not answered by the second tap on what has brought it', async () => {
  const { setStopped, stopName } = require('../../main/translation/stoppedChapters');
  await setStopped(stopName(WORK, 11, 'zh-Hans'), true, true);
  await app.open(11);
  await app.tapTwice('translation_reader_resume', YES);
  await expectAsked();
});

describe('"Do not translate"', () => {
  it('switches translation off for the work, and nothing is asked in it', async () => {
    await app.open(11);
    await app.tap(NO);
    expect(app.question()).toBeUndefined();
    expect(prefs().works).toEqual({});
    await app.open(12);
    await startApp();
    await app.open(11);
    expect(app.question()).toBeUndefined();
    expect(app.line()).toBeUndefined();
    expect(sent).toEqual([]);
  });

  it('is asked again when translation is switched on again', async () => {
    await app.open(11);
    await app.tap(NO);
    await app.toggle();
    await expectAsked();
    await app.tap(NO);
    await startApp();
    await app.open(11);
    await app.toggle();
    await expectAsked();
  });

  it('is for the paragraph that was asked for, too', async () => {
    await translated(11);
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 0 });
    await app.tap(NO);
    await app.toggle();
    expect(app.question()).toBeUndefined();
    await app.answer();
    expect(sent).toEqual([]);
    expect(app.shown()).toBe('012345');
  });
});

// A link in a chapter opens a work over the reader, and a link there the first work again.
describe('switched off in another reader of the work', () => {
  // The two readers, the question standing in both and two paragraphs shown below.
  async function both(page) {
    await translated(11, 2);
    await app.open(11, page);
    const over = app.reader();
    await over.open(12, page);
    await expectAsked(over);
    await expectAsked();
    return over;
  }
  function expectOff(reader = app) {
    expect(reader.question()).toBeUndefined();
    expect(reader.line()).toBeUndefined();
    expect(reader.isOn()).toBe(false);
    expect(reader.shown()).toBe('');
    expect(sent).toEqual([]);
  }

  it.each([
    ['', undefined, false],
    [' in incognito mode', { incognito: true }, false],
    [' when that cannot be stored', undefined, true],
  ])('it is off in the one below, once that is in front again%s', async (_, page, full) => {
    const over = await both(page);
    mockFull = full;
    await over.tap(NO);
    await over.close();
    const write = jest.spyOn(mockStore, 'set');
    await app.back();
    expectOff();
    await app.say({ type: 'tr:retry', seg: 3 });
    await app.reload();
    await app.open(13, page);
    expectOff();
    expect(write).not.toHaveBeenCalled();
    // One that is opened now does not ask either.
    const next = app.reader();
    await next.open(12, page);
    expectOff(next);
  });

  it.each([
    ['its page is loaded again', () => app.reload()],
    ['the app speaks another language', () => app.speak()],
  ])('it is off there also when %s before that', async (_, happens) => {
    const over = await both();
    await over.tap(NO);
    await happens();
    expectOff();
  });

  // One paragraph of the chapter below is on its way.
  it.each([
    ['with the answer', async over => {
      work = { ...work, tags: [] };
      await app.open(11);
      await over.open(12, { notes: NOTES });
      await over.tap(NO);
    }],
    ['with the switch', async over => {
      await app.open(11);
      await app.tap(YES);
      await over.open(12);
      await over.toggle();
    }],
  ])('what was being translated below goes no further, also while it is covered: %s', async (_, switchOff) => {
    await switchOff(app.reader());
    sent = [];
    await app.answer();
    expect(sent).toEqual([]);
    await app.back();
    expectOff();
  });

  it('what is about to begin below does not begin, also while it is covered', async () => {
    work = { ...work, tags: [] };
    let found;
    require('../../main/screens/translation/wholeWorkJobs').attachWholeWorkHost({ lookInto: () => new Promise(resolve => { found = resolve; }) });
    await app.open(11, { firstChapterID: 10, lastChapterID: 15 });
    require('../../main/translation/wishAnswers').noteSwitch(WORK, false);
    found();
    await app.back();
    expect(app.starts()).toBe(0);
    expectOff();
  });

  it('what is being translated of another work goes on', async () => {
    await app.open(11);
    await app.tap(YES);
    require('../../main/translation/wishAnswers').noteSwitch(WORK + 1, false);
    await app.answer();
    expect(sent).toEqual(all(11));
  });

  it('switched on again above, the rest goes out once the one below is in front', async () => {
    await app.open(11);
    await app.tap(YES);
    const over = app.reader();
    await over.open(12);
    await over.toggle();
    await app.answer();
    await over.toggle();
    await over.close();
    sent = [];
    await app.answer();
    expect(sent.filter(text => text.startsWith('11'))).toEqual([]);
    await app.back();
    await app.answer();
    expect(sent.filter(text => text.startsWith('11'))).toEqual(all(11, 1));
    expect(app.shown()).toBe('012345');
  });

  it('the one below stays as it is when it is on again above', async () => {
    const over = await both();
    await over.tap(NO);
    await over.toggle();
    await app.back();
    await expectAsked();
    expect(app.isOn()).toBe(true);
    expect(app.shown()).toBe('01');
  });

  it('switched on again below, it stays on', async () => {
    const over = await both();
    await over.tap(NO);
    await app.back();
    await app.toggle();
    await app.back();
    await expectAsked();
    expect(app.isOn()).toBe(true);
  });

  it.each([
    ['it is in front again', () => {}],
    ['the app speaks another language', () => app.speak()],
    ['its next chapter is opened', () => app.open(13)],
    ['the page is made anew for its next chapter', async () => {
      await app.close();
      await app.open(13);
    }],
  ])('one that is off does not start because the other was switched on, also when %s', async (_, happens) => {
    const over = await both();
    await over.tap(NO);
    await app.back();
    await over.toggle();
    await over.tap(YES);
    await app.answer();
    sent = [];
    await app.back();
    await happens();
    expectOff();
    // Switched on here, it stays on in the chapters that follow.
    await app.toggle();
    await app.close();
    await app.open(14);
    expect(app.isOn()).toBe(true);
    // One that is opened now goes by the switch of the work.
    const next = app.reader();
    await next.open(12);
    expect(next.isOn()).toBe(true);
  });
});

describe('what is stored already', () => {
  it('is shown without a question', async () => {
    await translated(11);
    await app.open(11);
    expect(app.question()).toBeUndefined();
    expect(app.shown()).toBe('012345');
  });

  it('is shown while the question about the rest stands', async () => {
    await translated(11, 2);
    await app.open(11);
    await expectAsked();
    expect(app.shown()).toBe('01');
  });
});

describe('the yes', () => {
  it('is remembered for the work', async () => {
    await app.open(11);
    await app.tap(YES);
    expect(prefs()).toMatchObject({ works: { [WORK]: true }, translateAnyway: { [WORK]: true } });
    await startApp();
    await app.open(12, { notes: NOTES });
    expect(app.question()).toBeUndefined();
    expect(app.line()).toBe('translation_reader_progress');
  });

  it('holds after translation was switched off and on', async () => {
    await app.open(11);
    await app.tap(YES);
    await app.toggle();
    await app.toggle();
    expect(app.question()).toBeUndefined();
    expect(app.line()).toBe('translation_reader_progress');
  });

  it('counts in the reader below, once that one is in front again', async () => {
    await translated(11, 2);
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 0 });
    const over = app.reader();
    await over.open(12);
    await expectAsked(over);
    await over.tap(YES);
    await app.answer();
    expect(sent).toEqual(all(12));
    expect(app.question()).toBe(ASKS);
    await over.close();
    await app.back();
    await app.answer();
    expect(app.question()).toBeUndefined();
    expect(sent.slice(PARAGRAPHS).sort()).toEqual(['11/0.', ...all(11, 2)]);
  });

  it('sends nothing twice when both show the same chapter', async () => {
    await app.open(11);
    const over = app.reader();
    await over.open(11);
    await over.tap(YES);
    await over.close();
    await app.back();
    await app.answer();
    expect(sent.sort()).toEqual(all(11));
    expect(app.shown()).toBe('012345');
  });

  it('is not for a "Continue" that waits below if the chapter has been stopped above since', async () => {
    const { setStopped, stopName } = require('../../main/translation/stoppedChapters');
    await setStopped(stopName(WORK, 11, 'zh-Hans'), true, true);
    await app.open(11);
    await app.tap('translation_reader_resume');
    await expectAsked();
    const over = app.reader();
    await over.open(11);
    await over.tap('translation_reader_resume');
    await over.tap(YES);
    await over.tap('translation_reader_stop');
    await over.close();
    sent = [];
    await app.back();
    await app.answer();
    expect(sent).toEqual([]);
    expect(app.question()).toBeUndefined();
    expect(app.line()).toBe('translation_reader_stopped');
    expect(JSON.parse(mockStore.get('TranslationStopped'))).toEqual(['7:11:zh-Hans']);
  });

  it('counts there also for what is asked for before it is in front', async () => {
    await translated(11);
    await app.open(11);
    const over = app.reader();
    await over.open(12);
    await over.tap(YES);
    await app.answer();
    sent = [];
    await app.say({ type: 'tr:stale', seg: 0 });
    expect(sent).toEqual(['11/0.']);
  });

  it('counts also when it cannot be stored', async () => {
    await app.open(11);
    mockFull = true;
    await app.tap(YES);
    await app.answer();
    expect(sent).toEqual(all(11));
    await app.open(12);
    expect(app.question()).toBeUndefined();
  });
});

describe('what one page has said', () => {
  beforeEach(() => { work = { ...work, tags: [] }; });

  it('is known in the other chapters, and after the next start', async () => {
    mockStore.set(PREFS, '{}');
    // Translation is off: nothing is asked, but it is remembered.
    await app.open(11, { notes: NOTES });
    expect(app.question()).toBeUndefined();
    await app.open(12);
    await app.toggle();
    await expectAsked();
    await startApp();
    await app.open(12);
    await expectAsked();
  });

  it('is nothing to ask about in another work', async () => {
    mockStore.set(PREFS, JSON.stringify({ works: { [WORK]: true }, authorWishes: [[8, WORDS]], translateAnyway: { 9: true } }));
    await app.open(11);
    expect(app.question()).toBeUndefined();
    expect(app.line()).toBe('translation_reader_progress');
  });

  it('is not what a character says in the text', async () => {
    await app.open(11, { notes: '<p>Thank you for reading!</p>' });
    expect(app.question()).toBeUndefined();
    expect(prefs().authorWishes ?? []).toEqual([]);
  });
});

// The notes for the whole work stand on its first and its last page. These can be on the device without having been
// opened since the app looks for such words.
describe('what a page that is on the device has', () => {
  const ends = { firstChapterID: 10, lastChapterID: 15 };
  const lookInto = look => require('../../main/screens/translation/wholeWorkJobs').attachWholeWorkHost({ lookInto: look });
  const has = chapter => async (id, chapters) => {
    if (chapters.includes(chapter)) await require('../../main/translation/wishAnswers').noteWish(id, WORDS, true);
  };
  beforeEach(() => { work = { ...work, tags: [] }; });

  it.each([['first', 10], ['last', 15]])('is asked about in any chapter: the page of the %s one', async (_, chapter) => {
    lookInto(has(chapter));
    await app.open(12, ends);
    await expectAsked();
    // Nor does the chapter start anew each time the reader is drawn.
    for (let i = 0; i < 3; i++) await app.incognito(false);
    expect(app.starts()).toBe(1);
    await app.tap(YES);
    await app.answer();
    expect(sent).toEqual(all(12));
  });

  it('is looked for by two starts at once, and only the later one makes a session', async () => {
    let found;
    lookInto(() => new Promise(resolve => { found = resolve; }));
    await app.open(12, ends);
    const first = found;
    await app.reload();
    first();
    await app.incognito(false);
    expect(app.starts()).toBe(0);
    found();
    await app.incognito(false);
    expect(app.starts()).toBe(1);
  });
});

// It is opened over the reader, and its question is left without an answer.
describe('what another page has shown since the chapter was opened', () => {
  const lookAtIt = async () => {
    const over = app.reader();
    await over.open(12, { notes: NOTES });
    expect(over.question()).toBe(ASKS);
    await over.close();
    sent = [];
    await app.back();
  };
  beforeEach(() => { work = { ...work, tags: [] }; });

  it('is asked about first where the question about the cost stands', async () => {
    mockAsksFrom = 2;
    await app.open(11);
    await lookAtIt();
    expect(app.question()).toBe('estimate');
    await app.tapTwice('translation_estimate_translate', YES);
    await expectAsked();
    await app.tap(YES);
    expect(app.question()).toBe('estimate');
    expect(sent).toEqual([]);
    await app.tap('translation_estimate_translate');
    await app.answer();
    expect(sent).toEqual(all(11));
  });

  it.each([
    ['one paragraph', PARAGRAPHS, 1, () => app.say({ type: 'tr:stale', seg: 0 }), ['11/0.']],
    ['the whole chapter', PARAGRAPHS, 1, () => app.menu('translation_reader_retranslate_chapter'), all(11)],
    ['what is out of date', PARAGRAPHS, 0, () => app.menu('translation_reader_update_stale'), all(11)],
  ])('is asked about before %s of a translated chapter is sent again', async (_, segs, version, ask, expected) => {
    await translated(11, segs, version);
    await app.open(11);
    await lookAtIt();
    expect(app.question()).toBeUndefined();
    await ask();
    await expectAsked();
    await app.tap(YES);
    await app.answer();
    expect(sent.sort()).toEqual(expected);
  });

  it.each([
    ['the reader goes on with a stopped chapter', () => app.tap('translation_reader_stop'), () => app.tap('translation_reader_resume')],
    ['a chapter goes on after an error', () => app.refuse('payment'), () => {}],
  ])('is asked about before %s', async (_, end, goOn) => {
    await app.open(11);
    await end();
    waiting = [];
    await lookAtIt();
    await goOn();
    await expectAsked();
    await app.tap(YES);
    await app.answer();
    expect(sent).toEqual(all(11));
    expect(app.line()).toBeUndefined();
  });

  it('does not hold up a chapter that is being sent', async () => {
    await app.open(11);
    await lookAtIt();
    await app.answer();
    expect(sent).toEqual(all(11, 1));
    expect(app.question()).toBeUndefined();
    expect(app.shown()).toBe('012345');
  });

  // Two paragraphs are there and the third is out.
  it.each([
    ['one of the two again', 1, () => app.say({ type: 'tr:stale', seg: 0 }), [0, 3, 4, 5]],
    ['one that waits for its turn', 1, () => app.say({ type: 'tr:stale', seg: 4 }), [3, 4, 5]],
    ['what is out of date', 0, () => app.menu('translation_reader_update_stale'), [0, 1, 3, 4, 5]],
  ])('holds up a chapter that is being sent once the reader asks for %s', async (_, version, ask, expected) => {
    await translated(11, 2, version);
    await app.open(11);
    await lookAtIt();
    await ask();
    await app.answer();
    await expectAsked();
    expect(app.shown()).toBe('012');
    await app.tap(YES);
    await app.answer();
    expect(sent.sort()).toEqual(expected.map(seg => `11/${seg}.`));
    expect(app.shown()).toBe('012345');
    expect(app.line()).toBeUndefined();
  });

  it.each([
    ['here', async () => {
      // Another page was over it once more.
      await app.back();
      await expectAsked();
      await app.tap(YES);
    }],
    ['on another page', async () => {
      await require('../../main/translation/wishAnswers').sayYes(WORK, true);
      await app.back();
    }],
  ])('a yes %s is for no more than what was going on: the rest of a stopped chapter stays', async (_, sayYes) => {
    await translated(11, 2);
    const { setStopped, stopName } = require('../../main/translation/stoppedChapters');
    await setStopped(stopName(WORK, 11, 'zh-Hans'), true, true);
    await app.open(11);
    await app.say({ type: 'tr:stale', seg: 1 });
    await app.refuse('payment');
    await lookAtIt();
    await expectAsked();
    await sayYes();
    await app.answer();
    expect(sent).toEqual(['11/1.']);
    expect(app.line()).toBe('translation_reader_stopped');
  });
});

describe('in incognito mode', () => {
  const incognito = { incognito: true, notes: NOTES };
  beforeEach(() => { work = { ...work, tags: [] }; });

  it('the answer holds, and neither it nor the words are stored', async () => {
    const before = mockStore.get(PREFS);
    await app.open(11, incognito);
    await expectAsked();
    await app.tap(YES);
    await app.open(12, incognito);
    expect(app.question()).toBeUndefined();
    expect(mockStore.get(PREFS)).toBe(before);
    sent = [];
    await startApp();
    await app.open(11, incognito);
    await expectAsked();
  });

  it('the switch holds until the app is ended, and is not stored', async () => {
    mockStore.set(PREFS, '{}');
    await app.open(11, { incognito: true });
    await app.toggle();
    expect(app.line()).toBe('translation_reader_progress');
    await app.close();
    await app.open(12, { incognito: true });
    expect(app.isOn()).toBe(true);
    const next = app.reader();
    await next.open(13, { incognito: true });
    expect(next.isOn()).toBe(true);
    expect(mockStore.get(PREFS)).toBe('{}');
    await startApp();
    await app.open(11, { incognito: true });
    expect(app.isOn()).toBe(false);
  });

  it('nor is it stored that translation was switched off', async () => {
    const before = mockStore.get(PREFS);
    await app.open(11, { incognito: true });
    await app.toggle();
    const next = app.reader();
    await next.open(12, { incognito: true });
    expect(next.isOn()).toBe(false);
    expect(mockStore.get(PREFS)).toBe(before);
  });

  it.each([[true, {}], [false, { [WORK]: true }]])('a switch turned before that is known is stored once it is, unless it is on: %s', async (on, works) => {
    mockStore.set(PREFS, '{}');
    await app.open(11, { incognito: null });
    await app.toggle();
    expect(mockStore.get(PREFS)).toBe('{}');
    expect(app.isOn()).toBe(true);
    await app.incognito(on);
    expect(prefs().works ?? {}).toEqual(works);
  });

  it('nothing is stored while it is not known yet whether it is on, and then the words are', async () => {
    const before = mockStore.get(PREFS);
    await app.open(11, { ...incognito, incognito: null });
    await expectAsked();
    expect(mockStore.get(PREFS)).toBe(before);
    await app.incognito(false);
    expect(prefs().authorWishes).toEqual([[WORK, WORDS]]);
  });
});

it('an engine that cannot read the work says so, and asks nothing', async () => {
  work = { ...work, language: 'Français' };
  app.setUp({ kind: 'on-device' });
  await app.open(11);
  expect(app.question()).toBeUndefined();
  expect(app.line()).toBe('translation_ask_language');
  await app.say({ type: 'tr:retry', seg: 0 });
  expect(mockToast).toHaveBeenCalledWith({ type: 'error', text2: 'translation_ask_language' });
  expect(sent).toEqual([]);
});

it('such an engine says so also where the reader goes on with a stopped chapter', async () => {
  work = { ...work, tags: [], language: 'Français' };
  await app.open(11);
  await app.tap('translation_reader_stop');
  app.setUp({ model: 'm2', kind: 'on-device' });
  await app.back();
  await app.tap('translation_reader_resume');
  expect(app.line()).toBe('translation_ask_language');
  expect(mockToast).not.toHaveBeenCalled();
});

describe('whoever does not see the question hears it when it comes', () => {
  const COST = 'estimate';

  it('from TalkBack, by the question itself', async () => {
    mockAsksFrom = 1;
    await app.open(11);
    expect(app.live()).toContain(ASKS);
    await app.tap(YES);
    expect(app.live()).toContain(COST);
    await app.tap('translation_estimate_translate');
    // How far it is would be read out all the time.
    expect(app.line()).toBe('translation_reader_progress');
    expect(app.live()).toEqual([]);
    expect(mockSay).not.toHaveBeenCalled();
  });

  it('from VoiceOver, once', async () => {
    mockSystem = 'ios';
    await startApp();
    mockAsksFrom = 1;
    await app.open(11);
    expect(mockSay.mock.calls).toEqual([[ASKS, { queue: true }]]);
    await app.tap(YES);
    expect(mockSay.mock.calls.slice(1)).toEqual([[COST, { queue: true }]]);
    await app.tap('translation_estimate_translate');
    await app.answer();
    expect(app.shown()).toBe('012345');
    expect(mockSay).toHaveBeenCalledTimes(2);
  });

  it('from VoiceOver, once its page is in front', async () => {
    mockSystem = 'ios';
    await startApp();
    await app.open(11, { covered: true });
    await expectAsked();
    expect(mockSay).not.toHaveBeenCalled();
    await app.back();
    expect(mockSay.mock.calls).toEqual([[ASKS, { queue: true }]]);
  });
});
