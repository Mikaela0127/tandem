/* eslint-disable no-new-func -- the scripts are source strings; the tests load them as the WebView would */
// The reading place with translations in the page: both scripts over a page whose layout is
// worked out here. A paragraph's own text is 100 high and its translation 60 (one block of
// each, from the top), so a place can be told from the scroll offset.
import { gestureScript } from '../main/reader/gestureScript';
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
    matchMedia: () => ({ matches: false }),
    // Where a smooth scroll goes, the tests take the page there themselves (glide).
    scrollTo: (x, y) => { if (typeof x === 'number') win.scrollY = Math.min(y, Math.max(0, height() - win.innerHeight)); },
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
    documentElement: { style: { scrollBehavior: '', setProperty(_name, value) { room = parseFloat(value); } } },
    body: {
      get scrollHeight() { return height(); },
      classList: { toggle: (name, on) => (on ? modes.add(name) : modes.delete(name)) },
    },
    createElement: element,
    createTextNode: text => node(3, { nodeValue: text }),
    createDocumentFragment: () => node(11, {}),
  };
  const page = new Function('window', 'document',
    `const TDM_CHAPTER_KEY = "1:2";\n${POSITION_SCRIPT_BODY}\n${TRANSLATION_SCRIPT_BODY}\n${gestureScript}
     return { report: tdmReportedPosition, restore: tdmRestorePosition, moved: tdmUserTookOver, turn: tdmScrollBy, scrolling: tdmScrolling };`,
  )(win, doc);
  let reportTimer;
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
    // The page moves on, by whatever: the app hears of it once it has stopped.
    glide(y) {
      win.scrollTo(0, y);
      page.scrolling();
      listeners.scroll.forEach(listener => listener());
      clearTimeout(reportTimer);
      reportTimer = setTimeout(page.report, 50);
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

  test('also when they are there before the saved place is known', () => {
    const page = open();
    page.init('bilingual');
    page.translate();
    page.restore({ key: '1:2', progress: 0.4, anchor: { seg: 5, offset: 1.5 } });
    expect(page.win.scrollY).toBeCloseTo(929, 1);
    expect(page.report()).toMatchObject({ anchor: { seg: 5 }, moved: false });
  });

  test('until then the same part of the original shows, and the saved place is not lost', () => {
    const { after, anchor } = leaveAndReturn('bilingual', 930);
    expect(anchor).toEqual({ seg: 5, offset: expect.closeTo(1.5, 1) });
    expect(after.win.scrollY).toBeCloseTo(551, 0); // half of paragraph 5
    expect(after.report()).toMatchObject({ anchor: { seg: 5, offset: expect.closeTo(0.5, 1) }, moved: false });
  });

  test('but never after the reader has moved', () => {
    const { after } = leaveAndReturn('bilingual', 930);
    after.scroll(720);
    after.translate();
    expect(after.win.scrollY).toBeCloseTo(7 * 160 + 20, 1);
  });

  test('it is put back also where the page only seems to be past it, being shorter without them', () => {
    const page = open();
    page.win.scrollTo(0, 1190);
    page.init('bilingual');
    page.restore({ key: '1:2', progress: 0.68, anchor: { seg: 12, offset: 0.5 } });
    expect(page.win.scrollY).toBeCloseTo(1249, 1);
  });

  test('nor if the reader has gone on before the saved place came, whatever else has come by then', () => {
    const page = open();
    page.win.scrollTo(0, 1210);
    page.init('bilingual');
    page.translate(0, 5);
    page.restore({ key: '1:2', progress: 0.4, anchor: { seg: 5, offset: 1.5 } });
    page.translate(5);
    expect(page.win.scrollY).toBeCloseTo(12 * 160 + 10, 1);
    expect(page.report()).toMatchObject({ anchor: { seg: 12 }, moved: true });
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
    jest.advanceTimersByTime(1000);
    expect(page.win.scrollY).toBe(scrollY);
    page.touch('touchend');
    jest.advanceTimersByTime(100);
    expect(page.report().anchor.offset).toBeCloseTo(1.5, 1);
  });

  test('a larger text or the line that says so does not replace the saved place', () => {
    const page = waiting();
    page.waiting(5);
    TEXT = 150;
    page.win.tdmTextResized();
    jest.runAllTimers();
    expect(page.report().moved).toBe(false);
    page.translate();
    expect(page.report().anchor.offset).toBeCloseTo(1.5, 1);
  });

  test('a place at the end of the shorter page is not the end of the chapter', () => {
    const page = waiting({ count: 6 });
    expect(page.report()).toMatchObject({ progress: 1, moved: false });
  });
});

describe('a chapter that was read to its end, and is opened again', () => {
  const END = COUNT * 160 - 300; // 20 paragraphs with their translations, in a window of 300
  const again = () => {
    const { after, anchor } = leaveAndReturn('bilingual', 5000);
    expect(anchor.seg).toBe(18);
    expect(after.report()).toMatchObject({ moved: false });
    return after;
  };

  test('comes back to it once its translations are there, in whatever order they come', () => {
    const page = again();
    for (const [from, to] of [[17, 20], [0, 5], [10, 17], [5, 10]]) {
      page.translate(from, to);
      expect(page.report().moved).toBe(false);
    }
    expect(page.win.scrollY).toBeCloseTo(END, 0);
    expect(page.report().progress).toBeCloseTo(1, 3);
  });

  test('a tap in between leaves it to come', () => {
    const page = again();
    page.touch('touchstart');
    page.moved();
    expect(page.report().moved).toBe(false);
    page.touch('touchend');
    page.translate();
    expect(page.win.scrollY).toBeCloseTo(END, 0);
  });

  test('so does a thumb that stays on the edge', () => {
    const page = again();
    page.touch('touchstart');
    page.moved();
    page.translate();
    jest.advanceTimersByTime(5100);
    expect(page.win.scrollY).toBeCloseTo(END, 0);
    expect(page.report().moved).toBe(false);
  });

  test('in larger text it stands at the same paragraph: longer than before, but nobody has moved', () => {
    const before = open();
    const { progress, anchor } = before.scroll(5000);
    TEXT = 150;
    const after = open();
    after.restore({ key: '1:2', progress, anchor });
    expect(after.report()).toMatchObject({ progress: expect.closeTo(0.95, 1), anchor: { seg: 17 }, moved: false });
  });

  test('in smaller text the whole end shows, and the paragraph is not forgotten', () => {
    const before = open();
    const { progress, anchor } = before.scroll(5000);
    TEXT = 50;
    const after = open();
    after.restore({ key: '1:2', progress, anchor });
    expect(after.report()).toMatchObject({ progress: 1, anchor: { seg: 14 }, moved: false });
    TEXT = 100;
    after.win.tdmTextResized();
    jest.runAllTimers();
    expect(after.report()).toMatchObject({ progress: 1, anchor, moved: false });
  });
});

describe('a report says who has moved the page', () => {
  test('the reader: with a finger, by the status bar, and back to where the script had left the page', () => {
    const page = open();
    expect(page.scroll(1000).moved).toBe(true);
    page.init('bilingual');
    page.translate(0, 5);
    expect(page.win.scrollY).toBeCloseTo(1300, 1);
    expect(page.report().moved).toBe(false);
    for (const y of [0, 1300, 0]) {
      page.win.scrollTo(0, y);
      expect(page.report().moved).toBe(true);
      expect(page.report().moved).toBe(false);
    }
  });

  test('the reader too where a translation has come before the report', () => {
    const page = open();
    page.init('bilingual');
    page.win.scrollTo(0, 1000);
    page.translate(0, 5);
    expect(page.report()).toMatchObject({ anchor: { seg: 10 }, moved: true });
  });

  test('not the reader where the window has changed', () => {
    const page = open();
    page.scroll(1000);
    page.win.innerWidth = 700;
    TEXT = 60;
    page.report();
    jest.runAllTimers();
    expect(page.win.scrollY).toBeCloseTo(600, 0);
    expect(page.report()).toMatchObject({ anchor: { seg: 10 }, moved: false });
  });
});

describe('new text waits until the page rests', () => {
  const at = y => {
    const page = open();
    page.init('bilingual');
    page.scroll(y);
    return page;
  };

  test('a page that is turned gets to where it was going', () => {
    const page = at(800);
    page.turn({ pages: 1 });
    page.translate(0, 5); // before the first step
    jest.advanceTimersByTime(20);
    page.glide(900);
    page.translate(5, 10);
    expect(page.win.scrollY).toBe(900);
    jest.advanceTimersByTime(20);
    page.glide(1100);
    jest.advanceTimersByTime(200);
    expect(page.win.scrollY).toBeCloseTo(1100 + 10 * TRANSLATION, 0);
    expect(page.report()).toMatchObject({ anchor: { seg: 11 }, moved: false });
  });

  test('so does what a finger has left moving', () => {
    const page = at(800);
    page.glide(850);
    page.translate(0, 5);
    jest.advanceTimersByTime(40);
    page.glide(950);
    jest.advanceTimersByTime(40);
    page.glide(1000);
    expect(page.win.scrollY).toBe(1000);
    jest.advanceTimersByTime(200);
    expect(page.win.scrollY).toBeCloseTo(1000 + 5 * TRANSLATION, 0);
  });

  test('what comes in one after the other does not wait for the page that the first one has moved', () => {
    const page = at(800);
    page.translate(0, 2);
    page.glide(page.win.scrollY); // the scroll that it has made
    page.translate(2, 4);
    expect(page.win.scrollY).toBeCloseTo(800 + 4 * TRANSLATION, 0);
  });

  test('a finger is waited for, but not a thumb that stays on the edge', () => {
    const page = at(800);
    page.touch('touchstart');
    page.translate(0, 5);
    jest.advanceTimersByTime(4900);
    expect(page.win.scrollY).toBe(800);
    jest.advanceTimersByTime(200);
    expect(page.win.scrollY).toBeCloseTo(800 + 5 * TRANSLATION, 0);
  });

  test('everything is done in the order it came in', () => {
    const page = at(800);
    page.touch('touchstart');
    page.translate(0, 5);
    page.mode('original');
    page.mode('translation');
    page.touch('touchend');
    jest.advanceTimersByTime(100);
    // Five of 60 and three of 100 that have no translation yet.
    expect(page.win.scrollY).toBeCloseTo(5 * TRANSLATION + 3 * TEXT, 0);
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

describe('the text changes', () => {
  const paragraphs = height => () => { TEXT = height; };
  // A finger has left the page moving: 50 more every 40 ms.
  const glide = (page, from, to) => {
    for (let y = from; y <= to; y += 50) {
      page.glide(y);
      jest.advanceTimersByTime(40);
    }
  };

  test('while the page glides: what is at the top stays there, and the page glides on from it', () => {
    const page = open();
    page.scroll(200);
    glide(page, 250, 1050);
    page.win.tdmChangeText(paragraphs(200));
    expect(page.win.scrollY).toBeCloseTo(2100, -1);
    page.glide(2300);
    page.win.tdmTextResized([]); // The font is there: it has been so all the time.
    expect(page.win.scrollY).toBe(2300);
    jest.advanceTimersByTime(40);
    // A second step of the slider, and a third before the page has gone on.
    page.win.tdmChangeText(paragraphs(100));
    page.win.tdmChangeText(paragraphs(300));
    expect(page.win.scrollY).toBeCloseTo(3450, -1);
    page.glide(3750);
    expect(page.report()).toMatchObject({ anchor: { seg: 12 }, moved: true });
    jest.runAllTimers();
    expect(page.win.scrollY).toBe(3750);
  });

  test('again, while the place is still being put back: also where the browser has moved the page', () => {
    const page = open();
    page.scroll(1050);
    page.win.tdmChangeText(paragraphs(200));
    page.win.scrollTo(0, 500);
    page.win.tdmChangeText(paragraphs(150));
    expect(page.win.scrollY).toBeCloseTo(1575, -1);
  });

  test('and the page stops there, as an iPhone does: it is the place of the reader', () => {
    const page = open();
    page.scroll(200);
    glide(page, 250, 1050);
    page.win.tdmChangeText(paragraphs(200));
    page.glide(page.win.scrollY); // the scroll that this was
    expect(page.report()).toMatchObject({ anchor: { seg: 10 }, moved: true });
  });

  test('right after a finger has begun to move the page', () => {
    const page = open();
    page.scroll(200);
    page.glide(1050);
    page.win.tdmChangeText(paragraphs(200));
    jest.advanceTimersByTime(700);
    expect(page.win.scrollY).toBeCloseTo(2100, -1);
    expect(page.report()).toMatchObject({ anchor: { seg: 10 }, moved: true });
  });

  test.each([
    ['the text changes', page => page.win.tdmChangeText(paragraphs(300))],
    ['the device is turned', page => { page.win.innerWidth = 700; page.touch('resize'); }],
    ['a wheel turns', page => { page.touch('wheel'); page.glide(1250); }],
  ])('on the way to the next screen, %s: the one after it counts from there', (_what, change) => {
    const page = open();
    page.init('bilingual');
    page.translate();
    page.scroll(1000);
    page.turn({ pages: 1 });
    jest.advanceTimersByTime(20);
    page.glide(1200);
    change(page);
    const goes = jest.spyOn(page.win, 'scrollTo');
    page.turn({ pages: 1 });
    expect(goes).toHaveBeenLastCalledWith({ top: page.win.scrollY + 300, behavior: 'smooth' });
  });

  describe('in a chapter that fits in the window', () => {
    // Three paragraphs and 120 under them in a window of 300, and a sheet over the page.
    const read = () => {
      const page = open({ count: 3 });
      page.win.tdmSetRoom(120, 200);
      expect(page.scroll(120)).toMatchObject({ progress: 1, moved: true });
      return page;
    };

    test('once its text is smaller, nobody has moved: it stays read', () => {
      const page = read();
      page.win.tdmChangeText(paragraphs(50));
      jest.runAllTimers();
      expect(page.report()).toMatchObject({ progress: 1, moved: false });
      page.win.tdmSetRoom(120, 0);
      page.glide(0); // by the browser
      expect(page.report()).toMatchObject({ progress: 0, moved: false });
      // In larger text there is something to read on.
      page.win.tdmChangeText(paragraphs(100));
      jest.runAllTimers();
      expect(page.scroll(60)).toMatchObject({ progress: 0.5, moved: true });
    });

    test('the page stays where it is under the sheet', () => {
      const page = read();
      page.win.tdmChangeText(paragraphs(50));
      jest.runAllTimers();
      page.scroll(110);
      page.win.tdmChangeText(paragraphs(40));
      expect(page.win.scrollY).toBeCloseTo(88, 0);
    });
  });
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

  test('leaves the last lines where they are when the text changes, and a translation comes right after', () => {
    const page = opened();
    page.init('bilingual');
    page.win.tdmSetRoom(120, 200);
    expect(page.scroll(1950)).toMatchObject({ progress: 1, anchor: { seg: 19 } });
    page.win.tdmChangeText(() => { TEXT = 150; });
    jest.advanceTimersByTime(200);
    page.translate(0, 3);
    const { scrollY } = page.win;
    expect(scrollY).toBeCloseTo(19 * 150 + 75.5 + 3 * TRANSLATION, 0);
    jest.runAllTimers();
    expect(page.win.scrollY).toBeCloseTo(scrollY, 0);
  });

  test('leaves the saved place at the same spot', () => {
    const page = opened();
    page.win.tdmSetRoom(120, 200);
    page.restore({ key: '1:2', progress: 0.5, anchor: null });
    expect(page.win.scrollY).toBe(910);
  });
});
