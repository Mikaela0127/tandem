// The reader's translation hook (main/screens/translation/useChapterTranslation.jsx):
// when a session is started, rebuilt or left alone. React Native, navigation and the
// translation modules are replaced by stand-ins; the hook runs in react-test-renderer.

import React from 'react';
import { act, create } from 'react-test-renderer';
import Toast from 'react-native-toast-message';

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
jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    useIsFocused: () => true,
    useNavigation: () => mockNavigation,
    // Runs on mount like the real one; a test calls mockFocus.current() to come back to
    // the screen.
    useFocusEffect: cb => {
      mockFocus.current = cb;
      useEffect(() => {
        cb();
      }, [cb]);
    },
  };
});
jest.mock('../../main/reader/translationScript', () => ({
  TRANSLATION_SCRIPT_BODY: '',
  translationCommandJs: command => JSON.stringify(command),
}));
jest.mock('../../main/translation/runtime', () => ({ activeRuntime: jest.fn() }));
jest.mock('../../main/translation/cacheDb', () => ({ translationCache: jest.fn() }));
jest.mock('../../main/translation/cache', () => ({
  chapterKey: (workId, chapterId, target) => `${workId}/${chapterId}/${target}`,
  recentOutputRatios: jest.fn(async () => []),
}));
jest.mock('../../main/translation/readerSession', () => ({ createReaderSession: jest.fn() }));
jest.mock('../../main/translation/readerPrefs', () => ({
  DEFAULT_COST_THRESHOLD: { USD: 0.1, CNY: 0.7 },
  loadReaderPrefs: jest.fn(),
  updateReaderPrefs: jest.fn(),
}));
jest.mock('../../main/translation/pricing', () => ({ pricingFor: () => null }));
jest.mock('../../main/translation/estimate', () => ({
  batchOverheadTokens: () => 0,
  calibratedOutputRatio: () => null,
  estimateChapter: () => ({}),
  needsApproval: () => false,
}));
jest.mock('../../main/translation/configStore', () => ({ loadTranslationSettings: jest.fn() }));
jest.mock('../../main/translation/setup', () => ({
  adviceFor: e => ({ key: 'advice', detail: e?.message }),
}));
jest.mock('../../main/screens/translation/glossaryShared', () => ({
  glossaryStore: jest.fn(async () => undefined),
  loadGlossary: jest.fn(async () => ({ entries: [] })),
  workContext: jest.fn(async () => ({ tags: ['Fandom A'], title: 'Work' })),
}));
jest.mock('../../main/screens/translation/estimateText', () => ({ estimateLines: () => ({ text: '', notes: [] }) }));
jest.mock('../../main/translation/glossary/candidates', () => ({ nameCandidates: () => ['Harry'] }));
jest.mock('../../main/translation/attribution', () => ({ providerNeedsGoogleAttribution: () => false }));

import { nodeDb } from './helpers/nodeDb';
import { GlossaryStore } from '../../main/translation/glossary/store';
import { useChapterTranslation } from '../../main/screens/translation/useChapterTranslation';
import { activeRuntime } from '../../main/translation/runtime';
import { translationCache } from '../../main/translation/cacheDb';
import { createReaderSession } from '../../main/translation/readerSession';
import { loadReaderPrefs, updateReaderPrefs } from '../../main/translation/readerPrefs';
import { loadTranslationSettings } from '../../main/translation/configStore';
import { glossaryStore, workContext } from '../../main/screens/translation/glossaryShared';

let mockNavigation;
// Another one for each test: how the switch was turned is known until the app is ended.
let work = 6;
const mockFocus = { current: null };

const t = key => key;
const theme = {};
const workDAO = {};
const webViewRef = { current: { injectJavaScript: jest.fn() } };

const CONFIG = { id: 'c1', presetId: 'openai', model: 'm1', instructions: '' };

function runtime(config = CONFIG, target = 'zh-Hans') {
  return { config, providerName: 'P', providerId: 'p', adapter: {}, scheduler: {}, limits: {}, target };
}

function settings(config = CONFIG, target = 'zh-Hans') {
  return { version: 1, configs: [config], activeId: config.id, target };
}

function prefs(on) {
  return {
    mode: 'bilingual',
    style: 'plain',
    costThreshold: { USD: 0.1, CNY: 0.7 },
    works: on ? { [work]: true } : {},
  };
}

function fakeSession() {
  let error = null;
  let stopped = false;
  return {
    dispose: jest.fn(),
    stop: jest.fn(() => {
      stopped = true;
    }),
    setGlossary: jest.fn(),
    retry: jest.fn(),
    retranslate: jest.fn(),
    retryFailed: jest.fn(),
    resume: jest.fn(() => {
      error = null;
      stopped = false;
    }),
    progress: () => ({ total: 3, done: 0, failed: 0, declined: 0, running: !error, error, stopped, approval: null, stale: 0 }),
    texts: () => ({ source: 'Harry ran.', translation: 'x' }),
    halt(e) {
      error = e;
    },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  });
}

let hook;
let renderer;
let sessions;

function Harness(props) {
  hook = useChapterTranslation(props);
  return React.createElement(React.Fragment, null, hook.button, hook.overlay);
}

const reader = props =>
  React.createElement(Harness, { webViewRef, workId: work, chapterID: 11, chapterKey: `${work}:11`, workTitle: 'Work', workDAO, isIncognitoMode: false, theme, t, ...props });

async function mount() {
  await act(async () => {
    renderer = create(reader());
  });
  await flush();
}

async function rerender(props) {
  await act(async () => {
    renderer.update(reader(props));
  });
  await flush();
}

async function pageReady() {
  await act(async () => {
    hook.onPageReady();
  });
  await flush();
}

async function focus() {
  await act(async () => {
    mockFocus.current();
  });
  await flush();
}

// The TouchableOpacity whose label is `label` (the t stand-in returns the key).
function pressable(label) {
  return renderer.root.findAll(
    n => n.type === 'TouchableOpacity' && n.findAll(c => c.type === 'Text' && c.props.children === label).length > 0,
  )[0];
}

function lineTexts() {
  return renderer.root.findAll(n => n.type === 'Text' && n.props.numberOfLines === 2).map(n => n.props.children);
}

// What the line offers; the menu, whose sheet the stand-ins show at all times, has the settings too.
function lineActions() {
  return renderer.root
    .findAll(n => n.type === 'TouchableOpacity' && n.props.hitSlop)
    .flatMap(n => n.findAll(c => c.type === 'Text').map(c => c.props.children));
}

beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  // Silences react-test-renderer's deprecation notice.
  global.IS_REACT_NATIVE_TEST_ENVIRONMENT = true;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockNavigation = { navigate: jest.fn() };
  work += 1;
  sessions = [];
  createReaderSession.mockImplementation(() => {
    const s = fakeSession();
    sessions.push(s);
    return s;
  });
  activeRuntime.mockImplementation(async () => runtime());
  translationCache.mockResolvedValue({});
  loadReaderPrefs.mockResolvedValue(prefs(true));
  updateReaderPrefs.mockResolvedValue(prefs(true));
  loadTranslationSettings.mockResolvedValue(settings());
});

afterEach(async () => {
  if (renderer) {
    await act(async () => {
      renderer.unmount();
    });
    renderer = null;
  }
});

describe('coming back to the reader', () => {
  it('starts again after a failed start, and the error goes', async () => {
    activeRuntime.mockRejectedValueOnce(new Error('bad url'));
    await mount();
    await pageReady();
    expect(sessions).toHaveLength(0);
    expect(lineTexts()).toEqual(['advice bad url']);

    await focus();
    expect(activeRuntime).toHaveBeenCalledTimes(2);
    expect(sessions).toHaveLength(1);
    expect(lineTexts()).toEqual([]);
  });

  it('only reloads the glossary when nothing changed', async () => {
    await mount();
    await pageReady();
    expect(sessions).toHaveLength(1);

    await focus();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].setGlossary).toHaveBeenCalledTimes(1);
    expect(sessions[0].resume).not.toHaveBeenCalled();
  });

  it('retries a halted session when the configuration is the same', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].halt(Object.assign(new Error('wrong key'), { kind: 'auth' })));

    await focus();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].resume).toHaveBeenCalledTimes(1);
  });

  it('rebuilds the session when the active configuration changed', async () => {
    await mount();
    await pageReady();
    const next = { ...CONFIG, model: 'm2' };
    loadTranslationSettings.mockResolvedValue(settings(next));
    activeRuntime.mockImplementation(async () => runtime(next));

    await focus();
    expect(sessions).toHaveLength(2);
    expect(sessions[0].dispose).toHaveBeenCalled();
    expect(createReaderSession.mock.calls[1][1].providerId).toBe('p');
  });

  it('rebuilds a halted session when the target language changed', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].halt(Object.assign(new Error('no balance'), { kind: 'payment' })));
    loadTranslationSettings.mockResolvedValue(settings(CONFIG, 'zh-Hant'));
    activeRuntime.mockImplementation(async () => runtime(CONFIG, 'zh-Hant'));

    await focus();
    expect(sessions).toHaveLength(2);
    expect(sessions[0].resume).not.toHaveBeenCalled();
    expect(createReaderSession.mock.calls[1][0].key).toBe(`${work}/11/zh-Hant`);
  });

  it('stops the session when the active configuration was removed', async () => {
    await mount();
    await pageReady();
    loadTranslationSettings.mockResolvedValue({ version: 1, configs: [], activeId: null, target: 'zh-Hans' });
    activeRuntime.mockResolvedValue(null);

    await focus();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].dispose).toHaveBeenCalled();
  });

  it('does nothing while translation is off', async () => {
    loadReaderPrefs.mockResolvedValue(prefs(false));
    await mount();
    await pageReady();
    await focus();
    expect(activeRuntime).not.toHaveBeenCalled();
  });
});

describe('the line of a halted chapter', () => {
  const halted = async (kind, answer = 'halted', said = 'advice halted') => {
    await mount();
    await pageReady();
    await act(async () => {
      sessions[0].halt(Object.assign(new Error(answer), { kind }));
      createReaderSession.mock.calls[0][1].onProgress(sessions[0].progress());
    });
    expect(lineTexts()).toEqual([said]);
  };

  it('says what the service says, without the rest of its answer', async () => {
    await halted('rate_limit', '{"error": {"message": "Too fast", "code": "429"}}', 'advice Too fast');
  });

  it('says nothing of an answer that is a page', async () => {
    await halted('network', '<html><body>502</body></html>', 'advice');
  });

  it('offers to go on after too many requests, which no setting changes', async () => {
    await halted('rate_limit');
    expect(lineActions()).toEqual(['translation_reader_resume']);
    await act(async () => pressable('translation_reader_resume').props.onPress());
    expect(sessions[0].resume).toHaveBeenCalledTimes(1);
  });

  it('leads to the settings after the others', async () => {
    await halted('auth');
    expect(lineActions()).toEqual(['translation_reader_settings']);
    await act(async () => pressable('translation_reader_settings').props.onPress());
    expect(mockNavigation.navigate).toHaveBeenCalledWith('TranslationSettings');
  });
});

describe('a work that is not in English', () => {
  const opened = async (kind, language) => {
    activeRuntime.mockImplementation(async () => ({ ...runtime(), adapter: { kind } }));
    workContext.mockResolvedValueOnce({ tags: [], title: 'Work', language });
    await mount();
    await pageReady();
    const [input, deps] = createReaderSession.mock.calls[0];
    // What the prompt is made from says nothing of the language.
    expect(input.work).toEqual({ title: 'Work' });
    return deps;
  };

  it('is not sent to an engine that reads only English, and the line says so', async () => {
    const deps = await opened('deepl', 'Русский');
    const chapter = { chars: 400, segments: 3 };
    let sent;
    await act(async () => {
      sent = deps.approve(chapter);
      deps.onProgress({ ...sessions[0].progress(), running: false, approval: chapter });
    });
    expect(sent).toBe(false);
    expect(lineTexts()).toEqual(['translation_ask_language']);
    expect(lineActions()).toEqual(['translation_reader_settings']);
  });

  it.each([
    ['a language model reads it', 'openai-compatible', 'Русский'],
    ['the work is in English', 'deepl', 'English'],
    ['the page leaves out what is Chinese', 'deepl', '中文-普通话 國語'],
    ['its language is not known', 'deepl', undefined],
    ['its language is not known', 'deepl', 'Unknown'],
  ])('is sent where %s (%s, %s)', async (_why, kind, language) => {
    const deps = await opened(kind, language);
    expect(deps.approve({ chars: 400, segments: 3 })).toBe(true);
  });

  // Those are not asked about as a chapter is, and another engine can have translated them.
  it.each([
    ['openai-compatible', [[1], [4]], [[2], [3]], []],
    ['deepl', [], [], Array(4).fill([{ type: 'error', text2: 'translation_ask_language' }])],
  ])('has its single paragraphs translated only by an engine that reads it (%s)', async (kind, retried, translated, said) => {
    await opened(kind, 'Русский');
    let time = 0;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => (time += 1000)); // a sheet takes no tap at once
    const page = (type, seg) => act(async () => hook.onMessage({ type, seg, key: `${work}:11` }));
    const press = label => act(async () => pressable(label).props.onPress());
    await page('tr:retry', 1);
    await page('tr:stale', 2);
    await page('tr:longpress', 3);
    await press('translation_reader_para_retranslate');
    await page('tr:declined', 4);
    await press('translation_reader_retry');
    clock.mockRestore();
    expect(sessions[0].retry.mock.calls).toEqual(retried);
    expect(sessions[0].retranslate.mock.calls).toEqual(translated);
    expect(Toast.show.mock.calls).toEqual(said);
  });
});

describe('the line of a chapter with failed paragraphs', () => {
  it('has them all tried again', async () => {
    await mount();
    await pageReady();
    const failed = { ...sessions[0].progress(), done: 1, failed: 2, running: false };
    await act(async () => createReaderSession.mock.calls[0][1].onProgress(failed));
    expect(lineTexts()).toEqual(['translation_reader_failed']);
    expect(lineActions()).toEqual(['translation_reader_retry']);
    await act(async () => pressable('translation_reader_retry').props.onPress());
    expect(sessions[0].retryFailed).toHaveBeenCalledTimes(1);
  });
});

describe('a new page for the same chapter', () => {
  it('goes on with the translation', async () => {
    await mount();
    await pageReady();
    await pageReady();
    expect(sessions).toHaveLength(2);
    expect(sessions[1].stop).not.toHaveBeenCalled();
  });

  it('leaves a stopped translation stopped, however often the page is replaced', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].stop());
    await pageReady();
    expect(sessions).toHaveLength(2);
    expect(sessions[1].stop).toHaveBeenCalledTimes(1);
    await pageReady();
    expect(sessions[2].stop).toHaveBeenCalledTimes(1);
  });

  it('counts a stop pressed while the new session is being made', async () => {
    await mount();
    await pageReady();
    const waiting = deferred();
    activeRuntime.mockImplementationOnce(() => waiting.promise);
    await pageReady();
    await act(async () => sessions[0].stop());
    waiting.resolve(runtime());
    await flush();
    expect(sessions[1].stop).toHaveBeenCalledTimes(1);
  });

  it('starts anew when the reader switches translation off and on', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].stop());
    for (let i = 0; i < 2; i++) {
      await act(async () => hook.keys[0].run());
      await flush();
    }
    expect(sessions).toHaveLength(2);
    expect(sessions[1].stop).not.toHaveBeenCalled();
  });
});

// Going on costs the reader money: only they can say so.
describe('a translation that the reader has stopped', () => {
  const useModel = model => {
    const next = { ...CONFIG, model };
    loadTranslationSettings.mockResolvedValue(settings(next));
    activeRuntime.mockImplementation(async () => runtime(next));
  };

  it('stays stopped after a change of the settings, until they go on', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].stop());
    useModel('m2');
    await focus();
    expect(sessions).toHaveLength(2);
    expect(sessions[1].stop).toHaveBeenCalledTimes(1);

    await act(async () => sessions[1].resume());
    useModel('m3');
    await focus();
    expect(sessions).toHaveLength(3);
    expect(sessions[2].stop).not.toHaveBeenCalled();
  });

  it('stays stopped after a change of the language of the app', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].stop());
    await rerender({ t: key => key });
    expect(sessions).toHaveLength(2);
    expect(sessions[1].stop).toHaveBeenCalledTimes(1);
  });

  it('stays stopped after a start that failed, or found no configuration', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].stop());
    useModel('m2');
    activeRuntime.mockRejectedValueOnce(new Error('bad url')).mockResolvedValueOnce(null);
    await focus();
    await focus();
    expect(sessions).toHaveLength(1);
    await focus();
    expect(sessions).toHaveLength(2);
    expect(sessions[1].stop).toHaveBeenCalledTimes(1);
  });

  it('starts anew when it is switched off and on faster than the switch is saved', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].stop());
    const saved = deferred();
    updateReaderPrefs.mockImplementation(() => saved.promise);
    for (let i = 0; i < 2; i++) await act(async () => { hook.keys[0].run(); });
    saved.resolve(prefs(true));
    await flush();
    expect(sessions).toHaveLength(2);
    expect(sessions[1].stop).not.toHaveBeenCalled();
  });

  it('does not stop the next chapter', async () => {
    await mount();
    await pageReady();
    await act(async () => sessions[0].stop());
    await rerender({ chapterID: 12, chapterKey: `${work}:12` });
    await pageReady();
    expect(sessions).toHaveLength(2);
    expect(sessions[1].stop).not.toHaveBeenCalled();
  });
});

describe('overlapping starts', () => {
  it('make one session when translation is turned off and on during a start', async () => {
    loadReaderPrefs.mockResolvedValue(prefs(false));
    const first = deferred();
    activeRuntime.mockImplementationOnce(() => first.promise);
    await mount();
    await pageReady();

    await act(async () => {
      hook.button.props.onPress();
    });
    await flush();
    expect(activeRuntime).toHaveBeenCalledTimes(1);

    // Off, then on again while the first start still waits.
    await act(async () => {
      pressable('translation_reader_turn_off').props.onPress();
    });
    await flush();
    await act(async () => {
      pressable('translation_reader_turn_on').props.onPress();
    });
    await flush();
    expect(sessions).toHaveLength(1);

    first.resolve(runtime());
    await flush();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].dispose).not.toHaveBeenCalled();
  });

  it('a start that fails after a newer one began shows no error', async () => {
    const first = deferred();
    activeRuntime.mockImplementationOnce(() => first.promise);
    await mount();
    await pageReady();
    await act(async () => {
      hook.onPageReady();
    });
    await flush();
    expect(sessions).toHaveLength(1);

    first.reject(new Error('late'));
    await flush();
    expect(lineTexts()).toEqual([]);
    expect(sessions[0].dispose).not.toHaveBeenCalled();
  });

  it('a start that resumes after the reader closed makes no session', async () => {
    const first = deferred();
    activeRuntime.mockImplementationOnce(() => first.promise);
    await mount();
    await pageReady();
    await act(async () => {
      renderer.unmount();
    });
    renderer = null;

    first.resolve(runtime());
    await flush();
    expect(translationCache).not.toHaveBeenCalled();
    expect(createReaderSession).not.toHaveBeenCalled();
  });
});

// What the reader has tapped since is newer than what was stored.
describe('a tap before the preferences have been read', () => {
  it.each([[true, false], [false, true]])('switched on: %s, stored: %s', async (on, stored) => {
    const reading = deferred();
    loadReaderPrefs.mockImplementationOnce(() => reading.promise);
    await mount();
    await pageReady();
    for (let i = 0; i < (on ? 1 : 2); i++) {
      await act(async () => hook.keys[0].run());
      await flush();
    }
    reading.resolve(prefs(stored));
    await flush();
    expect(hook.button.props.accessibilityState).toEqual({ selected: on });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].dispose).toHaveBeenCalledTimes(on ? 0 : 1);
  });

  it.each([['mode', 'translation'], ['style', 'bar']])('counts for the %s, and only for that', async (what, chosen) => {
    const stored = { ...prefs(true), mode: 'original', style: 'muted' };
    const reading = deferred();
    loadReaderPrefs.mockImplementationOnce(() => reading.promise);
    await mount();
    await pageReady();
    await act(async () => pressable(`translation_reader_${what}_${chosen}`).props.onPress());
    reading.resolve({ ...stored });
    await flush();
    const wanted = { mode: 'original', style: 'muted', [what]: chosen };
    const checked = () =>
      renderer.root
        .findAll(n => n.type === 'TouchableOpacity' && n.props.accessibilityState?.checked)
        .map(n => n.findByType('Text').props.children);
    // In the menu, on the page and in the store.
    expect(checked()).toEqual([`translation_reader_mode_${wanted.mode}`, `translation_reader_style_${wanted.style}`]);
    const commands = webViewRef.current.injectJavaScript.mock.calls.map(([command]) => JSON.parse(command));
    expect(commands.filter(({ cmd }) => cmd === 'init')).toEqual([expect.objectContaining(wanted)]);
    updateReaderPrefs.mock.calls.forEach(([change]) => change(stored));
    expect(stored).toMatchObject(wanted);
    // When they are read again, another reader can have chosen since.
    loadReaderPrefs.mockResolvedValue(prefs(true));
    await rerender({ t: key => t(key) });
    expect(checked()).toEqual(['translation_reader_mode_bilingual', 'translation_reader_style_plain']);
  });
});

describe('storage failures', () => {
  it('turning translation on still starts when the switch cannot be saved', async () => {
    loadReaderPrefs.mockResolvedValue(prefs(false));
    updateReaderPrefs.mockRejectedValue(new Error('disk'));
    await mount();
    await pageReady();

    await act(async () => {
      hook.button.props.onPress();
    });
    await flush();
    expect(sessions).toHaveLength(1);
  });

  it('turning translation on with unreadable settings starts and shows why', async () => {
    loadReaderPrefs.mockResolvedValue(prefs(false));
    loadTranslationSettings.mockRejectedValue(new Error('disk'));
    activeRuntime.mockRejectedValue(new Error('disk'));
    await mount();
    await pageReady();

    await act(async () => {
      hook.button.props.onPress();
    });
    await flush();
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    expect(lineTexts()).toEqual(['advice disk']);
  });

  it('unreadable reader preferences leave translation off', async () => {
    loadReaderPrefs.mockRejectedValue(new Error('disk'));
    await mount();
    await pageReady();
    expect(activeRuntime).not.toHaveBeenCalled();
    expect(hook.button.props.accessibilityState).toEqual({ selected: false });
  });
});

describe('the glossary', () => {
  it('opens with the work tags while translation is off', async () => {
    loadReaderPrefs.mockResolvedValue(prefs(false));
    await mount();
    await act(async () => {
      await pressable('glossary_title').props.onPress();
    });
    expect(workContext).toHaveBeenCalledWith(workDAO, work, 'Work');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('GlossaryList', {
      workId: String(work),
      workTitle: 'Work',
      tags: ['Fandom A'],
    });
  });

  it('a second tap on Save while saving adds the name once', async () => {
    const store = {
      listGlossaries: jest.fn(async () => []),
      createGlossary: jest.fn(async () => 1),
      addEntry: jest.fn(async () => {}),
    };
    glossaryStore.mockResolvedValue(store);
    let now = 1_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      await mount();
      await pageReady();
      await act(async () => {
        hook.onMessage({ type: 'tr:longpress', key: `${work}:11`, seg: 2 });
      });
      now += 1000;
      await act(async () => {
        pressable('glossary_reader_add').props.onPress();
      });
      await act(async () => {
        pressable('glossary_kind_keep').props.onPress();
      });
      const save = pressable('glossary_reader_save').props.onPress;
      await act(async () => {
        save();
        save();
      });
      await flush();
      expect(store.createGlossary).toHaveBeenCalledTimes(1);
      expect(store.addEntry).toHaveBeenCalledTimes(1);
      expect(store.addEntry).toHaveBeenCalledWith(1, { source: 'Harry', target: 'Harry', kind: 'keep', caseSensitive: true });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it.each([
    ['as it was added from the reader', { source: 'Harry', caseSensitive: true, note: null }],
    ['as it was written in the list, in any letter case', { source: 'harry', caseSensitive: false, note: 'the hero' }],
  ])('a name that is in the list already (%s) gets the new translation, not a second entry', async (_name, old) => {
    const store = new GlossaryStore(nodeDb());
    await store.ensureSchema();
    const id = await store.createGlossary({ name: 'Work', scope: 'work', scopeKey: String(work) });
    await store.addEntry(id, { target: '黑利', kind: 'name', ...old });
    glossaryStore.mockResolvedValue(store);
    let now = 1_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      await mount();
      await pageReady();
      await act(async () => hook.onMessage({ type: 'tr:longpress', key: `${work}:11`, seg: 2 }));
      now += 1000;
      await act(async () => pressable('glossary_reader_add').props.onPress());
      const field = label => renderer.root.findByProps({ accessibilityLabel: label });
      await act(async () => field('glossary_entry_source').props.onChangeText('Harry'));
      await act(async () => field('glossary_entry_target').props.onChangeText('哈利'));
      await act(async () => pressable('glossary_reader_save').props.onPress());
      await flush();
      const entries = await store.listEntries(id);
      expect(entries).toEqual([expect.objectContaining({ ...old, target: '哈利', kind: 'name' })]);
      expect(entries).toHaveLength(1);
    } finally {
      nowSpy.mockRestore();
    }
  });
});
