/* eslint-disable no-new-func -- the commands are source strings; the tests run them as the web view would */
// What the app does at the end of a chapter: the look of the two buttons, kudos, and the share sheet.
import React from 'react';
import { Platform, Share } from 'react-native';
import { act, create } from 'react-test-renderer';
import Toast from 'react-native-toast-message';
import { useChapterEnd } from '../main/reader/useChapterEnd';
import sendKudo, { isLoggedIn } from '../main/web/other/kudoRequest';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 1024, height: 768 }) },
  findNodeHandle: view => view.tag,
  Platform: { OS: 'ios', isPad: true },
  Share: { share: jest.fn(async () => ({})) },
  StyleSheet: { create: styles => styles },
  View: 'View',
}));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => {
  const { t } = jest.requireActual('./helpers/english');
  return { useTranslation: () => ({ t }) };
});
jest.mock('../main/web/other/kudoRequest', () => ({ __esModule: true, default: jest.fn(), isLoggedIn: jest.fn(async () => false) }));

const PLACE = { left: 0.25, width: 0.2, bottom: 100, height: 44 };
const works = { get: jest.fn() };
let kudos;
let tree;
let end;
let told; // to the page, since the last look
const webView = { current: { injectJavaScript: js => told.push(js) } };
const Reader = props => {
  end = useChapterEnd({
    webViewRef: webView,
    page: 1,
    workId: '7',
    workTitle: 'A Title',
    workDAO: works,
    kudoHistoryDAO: kudos,
    textScale: 1,
    toastTop: 90,
    below: 0,
    ...props,
  });
  return end.anchor;
};
const open = props =>
  act(async () => { tree = create(<Reader {...props} />, { createNodeMock: ({ props: { style } }) => ({ tag: 7, style }) }); });
const change = props => act(async () => tree.update(<Reader {...props} />));
const tap = (action, place = PLACE) => act(async () => end.onTap({ action, place }));
// What the buttons show, from the last command that the page got, or from any other.
const shown = (js = told.at(-1)) => {
  let look;
  new Function('window', js)({ tdmSetEnd: (given) => { look = given; } });
  return look;
};
const heart = js => [shown(js).kudos.name, shown(js).kudos.given, shown(js).kudos.busy];

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  Platform.OS = 'ios';
  told = [];
  const given = new Map();
  kudos = {
    get: jest.fn(async id => given.get(id) ?? null),
    add: jest.fn(async entry => { given.set(entry.workId, entry); }),
  };
  works.get.mockResolvedValue({ author: 'a_writer' });
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

describe('the heart', () => {
  test('is busy while kudos are on their way, and full then; the notice stands under the bar at the top', async () => {
    let arrives;
    sendKudo.mockReturnValueOnce(new Promise(resolve => { arrives = resolve; }));
    await open();
    expect(heart()).toEqual(['Kudos', false, false]);
    await tap('kudos');
    expect(heart()).toEqual(['Sending...', false, true]);
    await tap('kudos');
    await act(async () => arrives('sent'));
    expect(heart()).toEqual(['Kudos given', true, false]);
    expect(sendKudo.mock.calls).toEqual([['7']]);
    expect(kudos.add.mock.calls).toEqual([[{ workId: '7', date: Date.now() }]]);
    expect(Toast.show.mock.calls).toEqual([[expect.objectContaining({ type: 'success', topOffset: 90 })]]);
  });

  test('is full from the start for a work that got them, on every page that loads', async () => {
    await kudos.add({ workId: '7', date: 1 });
    await open({ page: 0 });
    expect(told).toEqual([]);
    expect(heart(end.script.slice(end.script.lastIndexOf('window.tdmSetEnd &&')))).toEqual(['Kudos given', true, false]);
    for (const page of [1, 2]) {
      told = [];
      await change({ page });
      expect(heart()).toEqual(['Kudos given', true, false]);
    }
    await tap('kudos');
    expect(sendKudo).not.toHaveBeenCalled();
  });

  test('is busy also when it is full and AO3 is asked about the account that is logged in', async () => {
    let arrives;
    sendKudo.mockReturnValueOnce(new Promise(resolve => { arrives = resolve; }));
    isLoggedIn.mockResolvedValueOnce(true);
    await kudos.add({ workId: '7', date: 1 });
    await open();
    await tap('kudos');
    expect(heart()).toEqual(['Sending...', false, true]);
    await act(async () => arrives('before'));
    expect(heart()).toEqual(['Kudos given', true, false]);
  });
});

describe('sharing', () => {
  const shared = () => Share.share.mock.calls.map(([content, options]) => ({ ...content, ...options }));

  test('hands title, author and address of the work to the system, from the place of the button', async () => {
    await open({ below: 60 });
    expect(tree.toJSON()).toBeNull();
    await tap('share');
    expect(works.get).toHaveBeenCalledWith('7');
    expect(shared()).toEqual([
      {
        title: 'A Title',
        subject: 'A Title',
        message: 'A Title\nby a_writer\nhttps://archiveofourown.org/works/7',
        anchor: 7,
      },
    ]);
    // Where the web view ends above the reader's bar, so does its page.
    const { pointerEvents, style } = tree.root.findByType('View').props;
    expect(pointerEvents).toBe('none');
    expect(Object.assign({}, ...style)).toEqual({ position: 'absolute', left: '25%', width: '20%', bottom: 160, height: 44 });
  });

  test.each([
    ['is anonymous', async () => ({ author: 'Anonymous' })],
    ['is not stored', async () => null],
    ['cannot be read', async () => { throw new Error('no database'); }],
  ])('names nobody where the work %s', async (_name, get) => {
    works.get.mockImplementation(get);
    await open();
    await tap('share');
    expect(shared()).toEqual([expect.objectContaining({ message: 'A Title\nhttps://archiveofourown.org/works/7' })]);
  });

  test('opens one sheet for two quick taps, and another one later', async () => {
    await open();
    await tap('share');
    await tap('share');
    expect(shared()).toHaveLength(1);
    jest.advanceTimersByTime(1000);
    await tap('share');
    expect(shared()).toHaveLength(2);
  });

  test('does without a place to point at, and bears that no sheet opens', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    Share.share.mockRejectedValueOnce(new Error('no sheet'));
    await open();
    await tap('share', { left: null, width: 0.2, bottom: 100, height: 44 });
    expect(shared()).toHaveLength(1);
    expect(shared()[0]).not.toHaveProperty('anchor');
    expect(logged).toHaveBeenCalledWith(expect.any(String), 'Error: no sheet');
    logged.mockRestore();
  });
});

// Android enlarges the letters of a page by itself, iOS does not; the height of the buttons is fixed.
test.each([
  ['ios', 1, 16, 18],
  ['ios', 1.5, 24, 27],
  ['ios', 3, 32, 36],
  ['android', 1.5, 16, 27],
  ['android', 4, 8, 36],
])('large text of the system enlarges them up to twice, on %s at %f', async (os, textScale, fontSize, iconSize) => {
  Platform.OS = os;
  await open({ textScale });
  expect(shown()).toMatchObject({ fontSize, iconSize });
});
