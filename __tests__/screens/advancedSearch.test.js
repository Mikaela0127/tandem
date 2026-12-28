// The tag fields of the filter form: what AO3 is asked for while the reader types, and which of
// its answers count.
import React from 'react';
import { act, create } from 'react-test-renderer';
import Toast from 'react-native-toast-message';
import AdvancedSearchScreen from '../../main/screens/advancedSearch';
import { forgetSearch } from '../../main/utils/currentSearch';
import { ao3Pacer } from '../../main/web/ao3Pace';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockWindow;
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Dimensions: { get: () => mockWindow, addEventListener: () => ({ remove: () => {} }) },
  Keyboard: { dismiss: () => {} },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  PixelRatio: { getFontScale: () => 1 },
  Platform: { OS: 'ios', select: options => options.ios },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('react-i18next', () => {
  const { t } = require('../helpers/english');
  return { useTranslation: () => ({ t }) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: async () => {} }));
jest.mock('../../main/components/common/AppModal', () => () => null);
jest.mock('../../main/components/common/CustomDropdown', () => Object.assign(() => null, { Item: () => null }));
jest.mock('../../main/web/other/tagUtils', () => ({ checkTagCanonical: jest.fn() }));
// The app's own pacer, on the clock of the test.
jest.mock('../../main/web/ao3Pace', () => {
  const real = jest.requireActual('../../main/web/ao3Pace');
  return { ...real, ao3Pacer: real.createPacer({ now: () => Date.now() }) };
});

let tree;
const form = open => <AdvancedSearchScreen currentTheme={{}} onClose={() => {}} onSearch={() => {}} open={open} />;
// The form begins 100 points below the top of the screen, and its field stands at 500.
const scrollTo = jest.fn();
const createNodeMock = ({ type: kind }) => ({
  scrollTo,
  getNativeScrollRef: () => ({ measureInWindow: report => report(0, 100) }),
  measureInWindow: kind === 'TextInput' ? report => report(0, 500) : undefined,
});
const field = () => tree.root.findAllByType('TextInput').find(({ props }) => props.accessibilityLabel === 'Characters');
const press = name => {
  const button = tree.root
    .findAllByType('TouchableOpacity')
    .find(it => it.props.accessibilityLabel === name || it.findAllByProps({ children: name }).length);
  return act(async () => button.props.onPress());
};
const type = text => act(async () => field().props.onChangeText(text));
const wait = ms => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const typeAndWait = async text => {
  await type(text);
  await wait(300);
};
const suggested = () =>
  tree.root
    .findAll(({ type: kind, props }) => kind === 'ScrollView' && props.nestedScrollEnabled)
    .flatMap(list => list.findAllByType('Text').map(({ props }) => props.children));
const wheel = () => tree.root.findAllByType('ActivityIndicator').length === 1;

// AO3, which answers when the test says so.
let waiting;
const asked = () => fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('term'));
const answer = (words, ...names) =>
  act(async () => waiting.get(words).resolve({ ok: true, json: async () => names.map(name => ({ id: name, name })) }));

let day = 0;
beforeEach(async () => {
  // Each test on a day of its own: no answer is kept from the one before, and no pause goes on.
  day += 1;
  jest.useFakeTimers({ now: day * 24 * 60 * 60 * 1000 });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  Toast.show.mockClear();
  waiting = new Map();
  global.fetch = jest.fn(
    url => new Promise((resolve, reject) => waiting.set(new URL(url).searchParams.get('term'), { resolve, reject })),
  );
  forgetSearch();
  mockWindow = { width: 390, height: 844 };
  scrollTo.mockClear();
  await act(async () => { tree = create(form(true), { createNodeMock }); });
  await press('Work Tags');
  await act(async () => field().props.onFocus());
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('suggests tags once the reader stops typing, and asks AO3 once for the same words', async () => {
  for (const words of ['ha', 'harry']) {
    await type(words);
    await wait(200);
  }
  await typeAndWait('harry p');
  expect(wheel()).toBe(true);
  await answer('harry p', 'Harry Potter', 'Harry Pearce');
  expect(wheel()).toBe(false);
  expect(suggested()).toEqual(['Harry Potter', 'Harry Pearce']);
  await press('Harry Potter');
  expect(field().props.value).toBe('');
  expect(suggested()).toEqual([]);
  await typeAndWait('harry p');
  expect(suggested()).toEqual(['Harry Potter', 'Harry Pearce']);
  expect(asked()).toEqual(['harry p']);
  expect(fetch.mock.calls[0][1].headers['User-Agent']).toContain('Tandem/');
});

test('asks AO3 for nothing while it wants a pause, says so once, and goes on after it', async () => {
  await typeAndWait('har');
  await act(async () => waiting.get('har').resolve({ ok: false, status: 429, headers: new Headers({ 'Retry-After': '60' }) }));
  expect(wheel()).toBe(false);
  for (const words of ['harr', 'harry', 'harry p']) await typeAndWait(words);
  expect(asked()).toEqual(['har']);
  expect(wheel()).toBe(false);
  expect(Toast.show).toHaveBeenCalledTimes(1);
  await wait(60 * 1000);
  await typeAndWait('harry po');
  expect(asked()).toEqual(['har', 'harry po']);
});

test('says so too when the pause has begun elsewhere', async () => {
  ao3Pacer.noteRateLimited(60);
  await typeAndWait('har');
  expect(asked()).toEqual([]);
  expect(wheel()).toBe(false);
  expect(Toast.show.mock.calls).toMatchObject([[{ type: 'info', text1: 'ao3_rate_limited_title' }]]);
});

test('an answer that comes late takes nothing away from the one for newer words', async () => {
  await typeAndWait('har');
  await typeAndWait('harry p');
  await typeAndWait('harry po');
  await answer('har', 'Harley Quinn');
  expect(suggested()).toEqual([]);
  // The newest words still wait for theirs.
  expect(wheel()).toBe(true);
  await answer('harry po', 'Harry Potter');
  await answer('harry p', 'Harry Pearce');
  expect(suggested()).toEqual(['Harry Potter']);
  expect(wheel()).toBe(false);
});

const GONE = {
  'they became a tag': () => act(async () => field().props.onSubmitEditing()),
  'the field was emptied': () => type(''),
  'the form was cleared': () => press('Clear'),
  'the reader searched': () => press('Search'),
};
const closeAndOpen = async () => {
  await act(async () => tree.update(form(false)));
  await act(async () => tree.update(form(true)));
};
describe.each(Object.entries(GONE))('when words are gone, because %s,', (_why, leave) => {
  test('what AO3 suggested for them does not come up beside new ones, nor what it still answers', async () => {
    await typeAndWait('har');
    await answer('har', 'Harley Quinn');
    await typeAndWait('harr');
    await leave();
    await type('ron');
    expect(suggested()).toEqual([]);
    await answer('harr', 'Harry Potter');
    expect(suggested()).toEqual([]);
  });

  test('nothing waits for their answer', async () => {
    await typeAndWait('har');
    await leave();
    expect(wheel()).toBe(false);
  });

  test('AO3 is not asked for them any more', async () => {
    await type('har');
    await leave();
    await wait(300);
    expect(asked()).toEqual([]);
  });
});

test('a closed form asks AO3 for nothing, and an open one only for the field in use', async () => {
  await type('har');
  await closeAndOpen();
  await press('Work Tags, har');
  expect(field().props.value).toBe('har');
  await wait(300);
  expect(asked()).toEqual([]);
  await act(async () => field().props.onFocus());
  await wait(300);
  expect(asked()).toEqual(['har']);
  await closeAndOpen();
  await answer('har', 'Harley Quinn');
  await press('Work Tags, har');
  expect(suggested()).toEqual([]);
  expect(wheel()).toBe(false);
});

test('a field that is left and used again has its suggestions without another request', async () => {
  await typeAndWait('har');
  await act(async () => field().props.onBlur());
  expect(wheel()).toBe(false);
  await answer('har', 'Harley Quinn');
  expect(suggested()).toEqual([]);
  await act(async () => field().props.onFocus());
  await wait(300);
  expect(suggested()).toEqual(['Harley Quinn']);
  expect(asked()).toEqual(['har']);
});

test('a request that fails leaves no suggestions, no wheel and no notice', async () => {
  await typeAndWait('har');
  await answer('har', 'Harley Quinn');
  await typeAndWait('harr');
  // Those for the words before stay until then.
  expect(suggested()).toEqual(['Harley Quinn']);
  await act(async () => waiting.get('harr').reject(new TypeError('Network request failed')));
  expect(suggested()).toEqual([]);
  expect(wheel()).toBe(false);
  await typeAndWait('harry');
  await act(async () => waiting.get('harry').resolve({ ok: false, status: 503 }));
  expect(suggested()).toEqual([]);
  expect(wheel()).toBe(false);
  expect(Toast.show).not.toHaveBeenCalled();
});

test('the field goes to the top of the form when suggestions come: the keyboard would lie over them', async () => {
  await typeAndWait('har');
  expect(scrollTo).not.toHaveBeenCalled();
  await answer('har', 'Harley Quinn');
  // From the top of the form, with room for its label.
  expect(scrollTo.mock.calls).toEqual([[{ y: 500 - 100 - 48 }]]);
  await typeAndWait('harr');
  await answer('harr', 'Harry Potter');
  expect(scrollTo).toHaveBeenCalledTimes(1);

  await act(async () => field().props.onBlur());
  const page = tree.root.findAll(({ type: kind, props }) => kind === 'ScrollView' && props.automaticallyAdjustKeyboardInsets)[0];
  // From 17 on the place where a movement ends may not be told, and the field's own is counted from it.
  expect(page.props.scrollEventThrottle).toBeLessThanOrEqual(16);
  await act(async () => page.props.onScroll({ nativeEvent: { contentOffset: { y: 200 } } }));
  await act(async () => field().props.onFocus());
  await wait(300);
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 200 + 500 - 100 - 48 });
});

test('on a phone held sideways it goes there without its label: with it, the keyboard would lie over the field', async () => {
  mockWindow = { width: 844, height: 390 };
  await typeAndWait('har');
  await answer('har', 'Harley Quinn');
  expect(scrollTo.mock.calls).toEqual([[{ y: 500 - 100 - 8 }]]);
});

const chips = () =>
  tree.root
    .findAllByType('TouchableOpacity')
    .map(({ props }) => props.accessibilityLabel)
    .filter(label => label?.startsWith('Delete '));

test('names typed with commas between them are a chip each, which go one by one', async () => {
  const enter = () => act(async () => field().props.onSubmitEditing());
  await type('克莱恩，阿蒙、');
  await enter();
  expect(field().props.value).toBe('');
  expect(chips()).toEqual(['Delete 克莱恩', 'Delete 阿蒙']);
  await type('阿蒙, 罗塞尔');
  await enter();
  expect(chips()).toEqual(['Delete 克莱恩', 'Delete 阿蒙', 'Delete 罗塞尔']);
  await press('Delete 阿蒙');
  expect(chips()).toEqual(['Delete 克莱恩', 'Delete 罗塞尔']);
  // A closed section says the same, also of names that are not added yet.
  await type('伦纳德、奥黛丽');
  await press('Work Tags');
  await press('Work Tags, 克莱恩 · 罗塞尔 · 伦纳德 · 奥黛丽');
});

// AO3's tags have the straight one, and hardly any the other, which looks the same.
test('a name typed with the curly apostrophe of an Apple keyboard becomes a tag with the straight one', async () => {
  await type('Howl’s，克莱恩');
  await act(async () => field().props.onSubmitEditing());
  await typeAndWait('Don’t，har');
  await answer('har', 'Harley’s');
  await press('Harley’s');
  // The one that was picked is AO3's own.
  expect(chips()).toEqual(["Delete Howl's", 'Delete 克莱恩', "Delete Don't", 'Delete Harley’s']);
});

test.each([
  ['Klein, har', 'har', ['Klein']],
  ['克莱恩，阿蒙、 har', 'har', ['克莱恩', '阿蒙']],
])('after a comma, as in "%s", AO3 suggests for the last name, and picking keeps those before it', async (typed, word, before) => {
  await typeAndWait(typed);
  expect(asked()).toEqual([word]);
  await answer(word, 'Harley Quinn');
  expect(suggested()).toEqual(['Harley Quinn']);
  await press('Harley Quinn');
  expect(field().props.value).toBe('');
  expect(chips()).toEqual([...before, 'Harley Quinn'].map(name => `Delete ${name}`));
});

test('a comma ends the suggestions for the name before it', async () => {
  await typeAndWait('har');
  await answer('har', 'Harley Quinn');
  await typeAndWait('har，');
  expect(suggested()).toEqual([]);
  await typeAndWait('har， ');
  expect(asked()).toEqual(['har']);
  expect(wheel()).toBe(false);
});
