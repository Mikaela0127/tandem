// "Translate whole work" for a work whose author asks for no translation, or for no use of AI. The dialog and
// the strip of the work page, the host that has the pages, and the real job controller, runner, session, cache
// and preferences; `startApp` loads all of it anew.
import { nodeDb } from './helpers/nodeDb';

let mockStore;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async key => mockStore.get(key) ?? null, setItem: async (key, value) => { mockStore.set(key, value); } },
}));
let mockSystem;
const mockSay = jest.fn();
jest.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibilityWithOptions: (...args) => mockSay(...args) },
  ActivityIndicator: 'ActivityIndicator',
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  DeviceEventEmitter: { emit: () => {} },
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  Platform: { OS: mockSystem, select: o => o.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: s => s, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
let mockCovered; // the work page, by another one
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => !mockCovered }));
// Tells the paragraphs of its page when it is asked to, as translationScript.js does.
jest.mock('react-native-webview', () => {
  const { forwardRef, useEffect, useImperativeHandle } = require('react');
  const Page = ({ injectedJavaScript, onMessage, source }, ref) => {
    const say = message =>
      onMessage({ nativeEvent: { data: JSON.stringify({ ...message, key: injectedJavaScript.split('\n')[0] }) } });
    useImperativeHandle(ref, () => ({
      injectJavaScript: () => say({ type: 'tr:segments', segments: [{ seg: 0, text: /<p>(Chapter .)/.exec(source.html)[1], kind: 'body' }] }),
    }));
    useEffect(() => say({ type: 'job-ready' }));
    return null;
  };
  return { WebView: forwardRef(Page) };
});
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext({}) }));
jest.mock('../../main/components/common/AppModal', () => ({ visible, children }) => (visible ? children : null));
jest.mock('../../main/reader/positionScript', () => ({ positionScript: key => key }));
jest.mock('../../main/reader/translationScript', () => ({ TRANSLATION_SCRIPT_BODY: '', translationCommandJs: () => '' }));
jest.mock('../../main/reader/wordRules', () => ({ applyWordReplaceRules: async html => html.replace('translate', 'read') }));
jest.mock('../../main/storage/Database', () => ({ database: { open: async () => { throw new Error('no glossaries here'); } } }));
jest.mock('../../main/translation/cacheDb', () => ({ translationCache: async () => mockDb }));
jest.mock('../../main/translation/configStore', () => ({
  loadTranslationSettings: async () => ({ activeId: 'c1', configs: [mockRuntime.config], target: 'zh-Hans' }),
}));
jest.mock('../../main/translation/keys', () => ({}));
jest.mock('../../main/translation/pricing', () => ({ pricingFor: () => null }));
jest.mock('../../main/translation/runtime', () => ({ activeRuntime: async () => mockRuntime, runtimeFor: async () => mockRuntime }));
jest.mock('../../main/utils/accessibility', () => ({ hiddenFromScreenReader: () => ({}) }));
jest.mock('../../main/utils/dialogInsets', () => ({ useDialogInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
let mockPages; // by chapter
let mockSaved; // the chapters that are on the device
jest.mock('../../main/downloads/Downloader', () => ({
  downloadChapter: async (_, chapter) => { mockSaved.add(chapter); },
  getDownloaded: async (_, chapter) => [mockPages[chapter], ''],
  isDownloaded: async (_, chapter) => mockSaved.has(chapter),
}));
jest.mock('../../main/web/worksScreen/fetchChapter', () => ({ fetchChapterWithTheme: async (_, chapter) => mockPages[chapter] }));

let mockDb;
let mockRuntime;
const WORDS = 'Please do not translate my works.';
const ASKS = `translation_wish_ask ${WORDS}`;
const PREFS = 'TranslationReaderPrefs';
const CHAPTERS = ['1', '2', '3'];
const page = (chapter, notes) =>
  `<html><body><div id="workskin">${
    notes ? `<div class="end notes module"><blockquote class="userstuff"><p>${notes}</p></blockquote></div>` : ''
  }<div class="userstuff"><p>Chapter ${chapter}</p><p>Do not translate this, he said.</p></div></div></body></html>`;

let sent;
let meanwhile; // while the first request is out
let work;
let incognito;
let app;
let later = 0;
const realNow = Date.now;
const prefs = () => JSON.parse(mockStore.get(PREFS) ?? '{}');

// The work page, with the dialog open or not.
async function startApp() {
  await app?.end();
  jest.resetModules();
  const React = require('react');
  const { act, create } = require('react-test-renderer');
  const { AppContext } = require('../../main/app');
  const { createScheduler } = require('../../main/translation/scheduler');
  const { default: WholeWorkHost } = require('../../main/screens/translation/WholeWorkHost');
  const { WholeWorkDialog, WholeWorkStrip, useWholeWork } = require('../../main/screens/translation/WholeWorkPanel');
  const { wholeWorkJobs } = require('../../main/screens/translation/wholeWorkJobs');
  const wishAnswers = require('../../main/translation/wishAnswers');

  const scheduler = createScheduler({ limits: { concurrency: 1, rpm: Infinity } });
  mockRuntime = {
    config: { id: 'c1', presetId: 'p', model: 'm1', instructions: '' },
    providerName: 'P',
    providerId: 'p',
    adapter: {
      kind: 'openai-compatible',
      model: 'm1',
      translateBatch: async ({ segments, work: told }) => {
        sent.push(...segments.map(s => s.text));
        meanwhile?.();
        expect(told).not.toHaveProperty('wish');
        return {
          translations: new Map(segments.map(s => [s.index, `譯${s.text}`])),
          finish: 'complete',
          model: 'm1',
          usage: { inputTokens: 1, outputTokens: 1 },
        };
      },
    },
    scheduler,
    limits: { concurrency: 1, batchSegments: 1, batchChars: 2500 },
    target: 'zh-Hans',
  };

  const t = (key, values) => (values?.words ? `${key} ${values.words}` : key);
  const workDAO = { get: async () => work };
  const settingsDAO = { getSettings: async () => ({ isIncognitoMode: incognito }) };
  let renderer = null;
  let state;
  let isOpen = false;
  function WorkPage() {
    state = useWholeWork('7');
    const all = { workId: '7', state, theme: {}, t };
    return (
      <>
        <WholeWorkDialog {...all} visible={isOpen} onClose={() => { isOpen = false; }} chapterIds={CHAPTERS} words="300" language="English" />
        <WholeWorkStrip {...all} />
      </>
    );
  }
  const render = async () => {
    const element = (
      <AppContext.Provider value={{ workDAO, isIncognitoMode: incognito }}>
        <WorkPage />
        <WholeWorkHost workDAO={workDAO} settingsDAO={settingsDAO} theme={{}} />
      </AppContext.Provider>
    );
    await act(async () => {
      if (renderer) renderer.update(element);
      else renderer = create(element);
    });
    await rest();
  };
  // Until nothing goes on any more.
  const rest = () =>
    act(async () => {
      for (let i = 0; i < 150; i++) await new Promise(r => setImmediate(r));
    });
  const texts = (root = renderer.root) => root.findAll(n => n.type === 'Text').map(n => n.props.children);
  const buttonOf = label => renderer.root.findAll(n => n.type === 'TouchableOpacity' && texts(n).includes(label))[0];
  const press = async label => {
    const button = buttonOf(label);
    if (!button) throw new Error(`${label} is not offered, only ${texts()}`);
    await act(async () => button.props.onPress());
    await render();
  };
  const doing = async something => {
    await act(async () => something());
    await rest();
  };
  app = {
    ...wishAnswers,
    texts,
    rowOf: label => Object.assign({}, ...[buttonOf(label).parent.props.style].flat()),
    // As in an older version, or before anything was known.
    startJob: () => doing(() => wholeWorkJobs.start({ workId: 7, target: 'zh-Hans', providerId: 'p', model: 'm1', chapters: CHAPTERS })),
    resumeJob: () => doing(() => wholeWorkJobs.resume(7, 'zh-Hans')),
    inFront: active => doing(() => wholeWorkJobs.setActive(active)),
    async openDialog() {
      isOpen = true;
      await render();
    },
    async tap(label) {
      later += 1000;
      await press(label);
    },
    // From another screen that was over the page.
    async back() {
      mockCovered = false;
      await render();
      await doing(() => state.reload());
    },
    job: () => wholeWorkJobs.get(7, 'zh-Hans'),
    async end() {
      await act(async () => renderer.unmount());
      wholeWorkJobs.setActive(false);
      scheduler.dispose();
    },
  };
  await render();
}

beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.IS_REACT_NATIVE_TEST_ENVIRONMENT = true;
});
beforeEach(async () => {
  mockStore = new Map();
  mockSaved = new Set();
  mockPages = Object.fromEntries(CHAPTERS.map(id => [id, page(id)]));
  mockDb = nodeDb();
  await require('../../main/translation/cache').migrateCache(mockDb);
  work = { title: 'Work', tags: ['Fluff'], description: 'A story.', descriptionHTML: '<p>A story.</p>', language: 'English' };
  incognito = false;
  sent = [];
  meanwhile = null;
  mockSystem = 'android';
  mockCovered = false;
  mockSay.mockClear();
  Date.now = () => realNow() + later;
  await startApp();
});
afterEach(async () => {
  await app.end();
  app = null;
  Date.now = realNow;
});

const EVERYTHING = ['Chapter 1', 'Chapter 2', 'Chapter 3'];
const expectAsked = async (next = 0) => {
  expect(await app.job()).toMatchObject({ state: 'paused', error: 'wish', nextIndex: next });
  expect(app.texts()).toContain(ASKS);
  expect(app.texts()).not.toContain('whole_work_resume');
  expect(sent).toEqual(EVERYTHING.slice(0, next));
};

describe('the dialog', () => {
  it.each([
    ['the tags', () => { work.tags.push(WORDS); }],
    ['the summary', () => { work.descriptionHTML = `<p>A story.</p><p>${WORDS}</p>`; }],
    ['a page that was opened once', () => { mockStore.set(PREFS, JSON.stringify({ authorWishes: [[7, WORDS]] })); }],
    ['the first chapter, which is stored', () => { mockPages[1] = page(1, WORDS); mockSaved.add('1'); }],
    ['the last chapter, which is stored', () => { mockPages[3] = page(3, WORDS); mockSaved.add('3'); }],
  ])('shows the words that the author has written in %s, above the estimate, and Start is the yes', async (_, write) => {
    write();
    await app.openDialog();
    const texts = app.texts();
    expect(texts.indexOf(ASKS)).toBeGreaterThan(-1);
    expect(texts.indexOf(ASKS)).toBeLessThan(texts.indexOf('whole_work_no_price'));
    await app.tap('whole_work_start');
    expect(sent).toEqual(EVERYTHING);
    expect(await app.job()).toMatchObject({ state: 'done', error: null });
    expect(prefs().translateAnyway).toEqual({ 7: true });
    // Asked once, not each time.
    await startApp();
    await app.openDialog();
    expect(app.texts()).toContain('whole_work_check');
    expect(app.texts()).not.toContain(ASKS);
  });

  it('keeps the yes of incognito mode only while the app runs', async () => {
    incognito = true;
    work.tags.push(WORDS);
    await startApp();
    await app.openDialog();
    expect(app.texts()).toContain(ASKS);
    await app.tap('whole_work_start');
    expect(sent).toEqual(EVERYTHING);
    expect(prefs().translateAnyway ?? {}).toEqual({});
    await app.openDialog();
    expect(app.texts()).not.toContain(ASKS);
    await startApp();
    await app.openDialog();
    expect(app.texts()).toContain(ASKS);
  });

  it('sends nothing and remembers no yes when it is closed', async () => {
    work.tags.push(WORDS);
    await app.openDialog();
    await app.tap('whole_work_cancel');
    expect(await app.job()).toBeNull();
    expect(prefs().translateAnyway ?? {}).toEqual({});
    await app.openDialog();
    expect(app.texts()).toContain(ASKS);
    expect(sent).toEqual([]);
  });

  it('shows nothing of the kind for any other work', async () => {
    mockStore.set(PREFS, JSON.stringify({ authorWishes: [[8, WORDS]] }));
    await app.openDialog();
    expect(app.texts().join()).not.toContain('translation_wish');
    await app.tap('whole_work_start');
    expect(sent).toEqual(EVERYTHING);
    expect(prefs().translateAnyway ?? {}).toEqual({});
  });
});

describe('a job', () => {
  it('that was started before the wish was known waits for the yes', async () => {
    work.tags.push(WORDS);
    await app.startJob();
    await expectAsked();
    // Neither the app in front again nor another resume is one.
    await app.inFront(false);
    await app.inFront(true);
    await app.resumeJob();
    await expectAsked();
    await app.tap('translation_wish_yes');
    expect(sent).toEqual(EVERYTHING);
    expect(await app.job()).toMatchObject({ state: 'done', error: null });
    expect(prefs().translateAnyway).toEqual({ 7: true });
  });

  it('that meets it in the notes of a chapter stops before that one is sent, and goes on there', async () => {
    mockPages[2] = page(2, WORDS);
    await app.openDialog();
    expect(app.texts().join()).not.toContain('translation_wish');
    await app.tap('whole_work_start');
    await expectAsked(1);
    await app.tap('translation_wish_yes');
    expect(sent).toEqual(EVERYTHING);
    expect(await app.job()).toMatchObject({ state: 'done', error: null });
  });

  it('stops as well when the reader opens such a page meanwhile', async () => {
    meanwhile = () => app.noteWish(7, WORDS, true);
    await app.startJob();
    await expectAsked(1);
  });

  it('that the reader stops then is gone, but the words are remembered', async () => {
    mockPages[2] = page(2, WORDS);
    await app.startJob();
    await expectAsked(1);
    await app.tap('whole_work_stop');
    expect(await app.job()).toBeNull();
    expect(prefs().translateAnyway).toEqual({});
    await startApp();
    await app.openDialog();
    expect(app.texts()).toContain(ASKS);
    expect(sent).toEqual(['Chapter 1']);
  });

  // Null: the settings cannot be read, and incognito mode can be on.
  it.each([[false], [true], [null]])('asks with the same words after the app was started again (incognito: %s)', async on => {
    incognito = on;
    const isOff = on === false;
    mockPages[2] = page(2, WORDS);
    await app.startJob();
    await expectAsked(1);
    expect(prefs().authorWishes ?? []).toEqual(isOff ? [[7, WORDS]] : []);
    await startApp();
    await expectAsked(1);
    await app.tap('translation_wish_yes');
    expect(sent).toEqual(EVERYTHING);
    expect(prefs().translateAnyway ?? {}).toEqual(isOff ? { 7: true } : {});
  });

  it('can be resumed like any other once there was a yes in the reader', async () => {
    work.tags.push(WORDS);
    await app.startJob();
    await expectAsked();
    await app.sayYes(7, true);
    await app.back();
    expect(app.texts().join()).not.toContain('translation_wish');
    expect(app.texts().join()).not.toContain('translation_advice');
    await app.tap('whole_work_resume');
    expect(sent).toEqual(EVERYTHING);
  });

  // Most often a chapter is open then.
  it.each([[false], [true]])('has VoiceOver read the question once its page is in front (covered: %s)', async covered => {
    mockSystem = 'ios';
    await startApp();
    work.tags.push(WORDS);
    mockCovered = covered;
    await app.startJob();
    await expectAsked();
    if (covered) expect(mockSay).not.toHaveBeenCalled();
    if (covered) await app.back();
    expect(mockSay.mock.calls).toEqual([[ASKS, { queue: true }]]);
    await app.tap('translation_wish_yes');
    expect(sent).toEqual(EVERYTHING);
    expect(mockSay).toHaveBeenCalledTimes(1);
  });

  // In large text the two are wider than a phone, and the row begins outside of the screen.
  it('lets the answers stand one below the other', async () => {
    work.tags.push(WORDS);
    await app.startJob();
    await expectAsked();
    expect(app.rowOf('translation_wish_yes')).toMatchObject({ flexWrap: 'wrap' });
  });

  it('does not go on by a second tap on what has brought the question', async () => {
    work.tags.push(WORDS);
    const now = Date.now();
    Date.now = () => now;
    await app.startJob();
    await expectAsked();
    await app.tap('translation_wish_yes');
    await expectAsked();
  });
});
