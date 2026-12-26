/* eslint-disable no-new-func -- the scripts are source strings; the tests load them as the WebView would */
// The reading place with translations in the page: both scripts over a page whose layout is
// worked out here. A paragraph's own text is 100 high and its translation 60 (one block of
// each, from the top), so a place can be told from the scroll offset.
import { POSITION_SCRIPT_BODY } from '../main/reader/positionScript';
import { TRANSLATION_SCRIPT_BODY } from '../main/reader/translationScript';

let TEXT = 100;
let TRANSLATION = 60;
const COUNT = 20;
const LINE = 20; // "on its way", under the original

function open({ count = COUNT } = {}) {
  const modes = new Set();
  const listeners = {};
  const win = {
    scrollY: 0,
    innerHeight: 300,
    innerWidth: 400,
    getComputedStyle: () => ({ marginTop: '0px' }),
    addEventListener: (type, listener) => { (listeners[type] ??= []).push(listener); },
    scrollTo: (_x, y) => { win.scrollY = Math.min(y, Math.max(0, height() - win.innerHeight)); },
    scrollBy: (_x, y) => win.scrollTo(0, win.scrollY + y),
  };
  // Keeps the getters of `extra`, which spreading it would read once.
  const node = (type, extra) => Object.defineProperties({
    nodeType: type, childNodes: [], parentNode: null,
    get firstChild() { return this.childNodes[0] ?? null; },
    get nextSibling() {
      const all = this.parentNode?.childNodes ?? [];
      return all[all.indexOf(this) + 1] ?? null;
    },
    remove() {
      const all = this.parentNode?.childNodes;
      if (all) all.splice(all.indexOf(this), 1);
      this.parentNode = null;
    },
    insertBefore(child, before) {
      for (const one of child.nodeType === 11 ? [...child.childNodes] : [child]) {
        one.remove();
        one.parentNode = this;
        this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, one);
      }
    },
    appendChild(child) { this.insertBefore(child, null); return child; },
    replaceWith(other) { this.parentNode.insertBefore(other, this); this.remove(); },
  }, Object.getOwnPropertyDescriptors(extra));
  const element = tag => node(1, {
    tagName: tag.toUpperCase(), className: '', setAttribute() {}, closest: () => null,
    querySelector: () => null, classList: { add() {}, remove() {}, contains: () => false },
    getClientRects() { return this.height > 0 ? [1] : []; },
    get height() {
      if (modes.has('tdm-mode-original')) return 0;
      return this.className === 'tdm-tr' ? TRANSLATION : this.className.startsWith('tdm-st') ? LINE : 0;
    },
    getBoundingClientRect() {
      const own = this.parentNode.childNodes.some(child => child.nodeType === 3) ? TEXT : 0;
      const top = this.parentNode.getBoundingClientRect().top + own;
      return { top, bottom: top + this.height, height: this.height };
    },
  });
  const root = { querySelectorAll: () => paragraphs };
  const paragraphs = Array.from({ length: count }, (_, i) => {
    const p = element('p');
    p.parentElement = root;
    p.appendChild(node(3, { nodeValue: `Paragraph ${i}` }));
    Object.defineProperty(p, 'height', {
      get: () => p.childNodes.reduce((sum, child) => sum + (child.nodeType === 3 ? TEXT : child.height), 0),
    });
    p.getBoundingClientRect = () => {
      const top = paragraphs.slice(0, i).reduce((sum, one) => sum + one.height, 0) - win.scrollY;
      return { top, bottom: top + p.height, height: p.height };
    };
    return p;
  });
  let room = 0; // under the text
  const height = () => paragraphs.reduce((sum, p) => sum + p.height, 0) + room;
  const doc = {
    readyState: 'complete', addEventListener() {}, getElementById: () => root, head: { appendChild() {} },
    documentElement: { style: { setProperty(_name, value) { room = parseFloat(value); } } },
    body: {
      get scrollHeight() { return height(); },
      classList: { toggle: (name, on) => (on ? modes.add(name) : modes.delete(name)) },
    },
    createElement: element,
    createTextNode: text => node(3, { nodeValue: text }),
    createDocumentFragment: () => node(11, {}),
  };
  const page = new Function('window', 'document',
    `const TDM_CHAPTER_KEY = "1:2";\n${POSITION_SCRIPT_BODY}\n${TRANSLATION_SCRIPT_BODY}
     return { report: tdmReportedPosition, restore: tdmRestorePosition, moved: tdmUserTookOver };`,
  )(win, doc);
  const send = command => win.tdmTrCommand({ key: '1:2', ...command });
  return {
    ...page,
    win,
    mode: mode => send({ cmd: 'mode', mode }),
    init: mode => send({ cmd: 'init', mode, labels: { retry: 'r', declined: 'd', stale: 's' } }),
    waiting: seg => send({ cmd: 'state', items: [{ seg, state: 'waiting' }] }),
    touch: type => (listeners[type] ?? []).forEach(listener => listener({ touches: type === 'touchstart' ? [1] : [] })),
    translate: (from = 0, to = count) => send({
      cmd: 'apply',
      items: Array.from({ length: to - from }, (_, i) => ({ seg: from + i, text: '譯文' })),
    }),
    scroll(y) {
      page.moved();
      win.scrollTo(0, y);
      return page.report();
    },
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  TEXT = 100;
  TRANSLATION = 60;
});
afterEach(() => jest.useRealTimers());

// Leaves the chapter at scroll offset y and opens it again, without its translations.
function leaveAndReturn(mode, y) {
  const before = open();
  before.init(mode);
  before.translate();
  const { progress, anchor } = before.scroll(y);
  const after = open();
  after.restore({ key: '1:2', progress, anchor });
  after.init(mode);
  return { after, anchor };
}

describe('a chapter opened again gets its translations after the place was put back', () => {
  // A paragraph with its translation is 160 high: 5 of them are 800.
  test.each([
    ['in the original', 'bilingual', 850],
    ['in the translation', 'bilingual', 930],
    ['with translations alone', 'translation', 5 * TRANSLATION + 30],
  ])('%s', (_name, mode, y) => {
    const { after, anchor } = leaveAndReturn(mode, y);
    expect(anchor.seg).toBe(5);
    after.translate();
    expect(after.win.scrollY).toBeCloseTo(y, 1);
    expect(after.report().anchor.offset).toBeCloseTo(anchor.offset, 2);
  });

  test('whatever the order they arrive in', () => {
    const { after } = leaveAndReturn('bilingual', 930);
    after.translate(6, COUNT);
    after.translate(5, 6);
    after.translate(0, 5);
    expect(after.win.scrollY).toBeCloseTo(930, 1);
  });

  test('until then the same part of the original shows, and the saved place is not lost', () => {
    const { after, anchor } = leaveAndReturn('bilingual', 930);
    expect(after.win.scrollY).toBeCloseTo(551, 0); // half of paragraph 5
    expect(after.report().anchor).toEqual(anchor);
  });

  test('but never after the reader has moved', () => {
    const { after } = leaveAndReturn('bilingual', 930);
    after.scroll(720);
    after.translate();
    expect(after.win.scrollY).toBeCloseTo(7 * 160 + 20, 1);
  });
});

describe('while the translation at the saved place is on its way', () => {
  const SAVED = { seg: 5, offset: 1.5 };
  const waiting = options => {
    const page = open(options);
    page.restore({ key: '1:2', progress: 0.4, anchor: SAVED });
    page.init('bilingual');
    return page;
  };

  test('a scroll without a touch (the status bar, a screen reader) ends the wait', () => {
    const page = waiting();
    page.win.scrollTo(0, 1210);
    expect(page.report().anchor).toEqual({ seg: 12, offset: 0.11 });
    page.translate(5, 6);
    expect(page.win.scrollY).toBeCloseTo(1210 + TRANSLATION, 1); // the same text at the top
  });

  test('a tap does not', () => {
    const page = waiting();
    page.touch('touchstart');
    page.moved();
    page.touch('touchend');
    page.translate();
    expect(page.report().anchor.offset).toBeCloseTo(1.5, 1);
  });

  test('the page does not go there under a finger', () => {
    const page = waiting();
    const { scrollY } = page.win;
    page.touch('touchstart');
    page.moved();
    page.translate(5, 6);
    expect(page.win.scrollY).toBe(scrollY);
    page.touch('touchend');
    expect(page.report().anchor.offset).toBeCloseTo(1.5, 1);
  });

  test('a larger text or the line that says so does not replace the saved place', () => {
    const page = waiting();
    page.waiting(5);
    TEXT = 150;
    page.win.tdmTextResized();
    jest.runAllTimers();
    expect(page.report()).toEqual({ progress: 0.4, anchor: SAVED });
    page.translate();
    expect(page.report().anchor.offset).toBeCloseTo(1.5, 1);
  });

  test('a place at the end of the shorter page is not the end of the chapter', () => {
    const page = waiting({ count: 6 });
    expect(page.report()).toEqual({ progress: 0.4, anchor: SAVED });
  });
});

test('the line under a paragraph moves nothing the reader is reading', () => {
  const page = open();
  page.init('bilingual');
  page.scroll(5 * TEXT + 90);
  page.waiting(5);
  expect(page.win.scrollY).toBeCloseTo(5 * TEXT + 90, 1);
  page.translate(5, 6);
  expect(page.win.scrollY).toBeCloseTo(5 * TEXT + 90, 1);
});

test('another display of translations keeps the sentence at the top', () => {
  const page = open();
  page.init('bilingual');
  page.translate();
  page.scroll(8 * 160 + 50);
  page.mode('original');
  expect(page.win.scrollY).toBeCloseTo(8 * TEXT + 50, 1);
  page.mode('translation');
  expect(page.win.scrollY).toBeCloseTo(8 * TRANSLATION + 30, 0);
  page.mode('bilingual');
  expect(page.report().anchor.seg).toBe(8);
});

test('at the top of a chapter, smaller text asks for the paragraphs that show now', () => {
  const page = open();
  page.init('bilingual');
  jest.runAllTimers();
  page.win.ReactNativeWebView = { postMessage: jest.fn() };
  TEXT = 50;
  page.win.tdmTextResized();
  jest.runAllTimers();
  expect(page.win.scrollY).toBe(0);
  const sent = page.win.ReactNativeWebView.postMessage.mock.calls.map(([message]) => JSON.parse(message));
  expect(sent).toEqual([expect.objectContaining({ type: 'tr:visible', first: 0, last: 6 })]);
});

test('larger text from the system keeps the sentence at the top', () => {
  const page = open();
  page.init('bilingual');
  page.translate();
  page.scroll(8 * 160 + 50);
  TEXT = 150;
  TRANSLATION = 90;
  page.win.tdmTextResized();
  // The place is read 1 below the top, which is 1.5 in text half as large again.
  expect(page.win.scrollY).toBeCloseTo(8 * 240 + 75.5, 1);
  jest.runAllTimers();
  expect(page.win.scrollY).toBeCloseTo(8 * 240 + 75.5, 1);
  expect(page.report().anchor.seg).toBe(8);
});

describe('a sheet over the page', () => {
  // 20 paragraphs of 100 in a window of 300, and 120 under them: the end is at 1820.
  const opened = () => {
    const page = open();
    page.win.tdmSetRoom(120, 0);
    return page;
  };

  test('makes room to scroll the last lines clear of it, which counts as the end', () => {
    const page = opened();
    expect(page.scroll(5000)).toMatchObject({ progress: 1 });
    expect(page.win.scrollY).toBe(1820);
    page.win.tdmSetRoom(120, 200);
    expect(page.report().progress).toBe(1);
    expect(page.scroll(5000).progress).toBe(1);
    expect(page.win.scrollY).toBe(2020);
    expect(page.scroll(910).progress).toBe(0.5);
  });

  test('leaves the saved place at the same spot', () => {
    const page = opened();
    page.win.tdmSetRoom(120, 200);
    page.restore({ key: '1:2', progress: 0.5, anchor: null });
    expect(page.win.scrollY).toBe(910);
  });
});
