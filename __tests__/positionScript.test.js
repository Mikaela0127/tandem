import { positionScript } from '../main/reader/positionScript';

// Runs the injected script against stub blocks: visible block i spans
// [i*h, i*h+h), h = 100 until resize(), in document coordinates; viewport 300 px.
function load(specs, { scrollY = 0, readyState = 'complete', width = 400 } = {}) {
  const posted = [];
  const win = {
    scrollY,
    innerHeight: 300,
    innerWidth: width,
    ReactNativeWebView: { postMessage: m => posted.push(JSON.parse(m)) },
    scrollTo: (_x, y) => {
      win.scrollY = y;
    },
    listeners: {},
    addEventListener: (name, fn) => {
      win.listeners[name] = fn;
    },
  };
  const root = { querySelectorAll: () => elements };
  let row = 0;
  let h = 100;
  const elements = specs.map(spec => {
    const visible = spec.hidden !== true;
    const place = visible ? row++ : 0;
    const el = {
      tagName: spec.tag || 'P',
      parentElement: root,
      firstChild: spec.text === undefined ? null : { nodeType: 3, nodeValue: spec.text, nextSibling: null },
      querySelector: () => (spec.hasBlockInside ? {} : null),
      getClientRects: () => (visible ? [1] : []),
      getBoundingClientRect: () =>
        visible
          ? { top: place * h - win.scrollY, bottom: (place + 1) * h - win.scrollY, height: h }
          : { top: 0, bottom: 0, height: 0 },
    };
    return el;
  });
  specs.forEach((spec, i) => {
    if (spec.parent !== undefined) elements[i].parentElement = elements[spec.parent];
  });
  const doc = { readyState, getElementById: () => root, body: { scrollHeight: row * h } };
  const grow = newHeight => {
    h = newHeight;
    doc.body.scrollHeight = row * h;
  };
  // The lines break anew: every block gets another height, the scroll offset stays.
  const resize = (newWidth, newHeight) => {
    win.innerWidth = newWidth;
    grow(newHeight);
    win.listeners.resize();
  };
  const api = new Function(
    'window',
    'document',
    `${positionScript('w1:7')}
     return { tdmCurrentPosition, tdmReportedPosition, tdmScrolling, tdmHeightsChanged, tdmHeightsWillChange, tdmRestorePosition, tdmBlocks, tdmUserTookOver, setMoved: v => { tdmUserMoved = v; } };`,
  )(win, doc);
  return { win, api, posted, doc, resize, grow };
}

const paragraphs = n => Array.from({ length: n }, () => ({ tag: 'P' }));

describe('position script', () => {
  test('anchor is the block at the top; progress is the scroll fraction', () => {
    const { api } = load(paragraphs(20), { scrollY: 450 });
    const { progress, anchor } = api.tdmCurrentPosition();
    expect(anchor.seg).toBe(4);
    expect(anchor.offset).toBeCloseTo(0.51, 2);
    expect(progress).toBeCloseTo(450 / 1700, 5);
  });

  test('progress is 1 at the end of the chapter', () => {
    const { api } = load(paragraphs(20), { scrollY: 1700 });
    expect(api.tdmCurrentPosition().progress).toBe(1);
  });

  test('text-holding divs are blocks, wrapper divs and nested blocks are not', () => {
    const { api } = load([
      { tag: 'DIV' }, // wrapper without own text: not a block
      { tag: 'P', parent: 0 },
      { tag: 'DIV', text: 'line one' }, // <div> with <br> text: a block
      { tag: 'P', parent: 2 }, // inside a block: not a block
    ]);
    expect(api.tdmBlocks().length).toBe(2);
  });

  test('a wrapper div with a stray line of text does not swallow its paragraphs', () => {
    const { api } = load([
      { tag: 'DIV', text: '***', hasBlockInside: true },
      { tag: 'P', parent: 0 },
      { tag: 'P', parent: 0 },
    ]);
    expect(api.tdmBlocks().length).toBe(2);
  });

  test('anchor indices count hidden blocks, so they stay stable', () => {
    const { api } = load([{ tag: 'P' }, { tag: 'P', hidden: true }, { tag: 'P' }, { tag: 'P' }, { tag: 'P' }], {
      scrollY: 150,
    });
    expect(api.tdmCurrentPosition().anchor.seg).toBe(2);
  });

  test('restoring an anchor returns to the same anchor and acknowledges', () => {
    const { win, api, posted } = load(paragraphs(20));
    api.tdmRestorePosition({ key: 'w1:7', progress: 0.3, anchor: { seg: 4, offset: 0.51 } });
    expect(win.scrollY).toBeCloseTo(450, 5);
    expect(api.tdmCurrentPosition().anchor.seg).toBe(4);
    expect(posted).toEqual([{ type: 'restored', key: 'w1:7' }]);
  });

  test('old rows without an anchor restore by fraction', () => {
    const { win, api } = load(paragraphs(20));
    api.tdmRestorePosition({ key: 'w1:7', progress: 0.5, anchor: null });
    expect(win.scrollY).toBe(850);
  });

  test('a position for another chapter is ignored', () => {
    const { win, api, posted } = load(paragraphs(20));
    api.tdmRestorePosition({ key: 'w1:8', progress: 0.5, anchor: { seg: 9, offset: 0 } });
    expect(win.scrollY).toBe(0);
    expect(posted).toEqual([]);
  });

  test('restores once per page and never after the reader moved', () => {
    const { win, api, posted } = load(paragraphs(20));
    const position = { key: 'w1:7', progress: 0, anchor: { seg: 3, offset: 0 } };
    api.tdmRestorePosition(position);
    win.scrollTo(0, 1200);
    api.tdmRestorePosition(position); // duplicate send
    expect(win.scrollY).toBe(1200);
    expect(posted.length).toBe(2);

    const moved = load(paragraphs(20));
    moved.api.setMoved(true);
    moved.win.scrollTo(0, 40);
    moved.api.tdmRestorePosition(position);
    expect(moved.win.scrollY).toBe(40);
    expect(moved.posted).toEqual([{ type: 'restored', key: 'w1:7' }]);
    moved.win.scrollTo(0, 0);
    moved.api.tdmRestorePosition(position);
    expect(moved.win.scrollY).toBe(0);
  });

  // On Android the script comes only when every picture is there, and the text shows long before.
  test.each([
    ['the place comes at once', () => {}],
    ['the place comes after a report', api => api.tdmReportedPosition()],
  ])('a page that was read on before the script came is not taken back: %s', (_name, between) => {
    const { win, api, posted } = load(paragraphs(100), { scrollY: 6000 });
    between(api);
    api.tdmRestorePosition({ key: 'w1:7', progress: 0.2, anchor: { seg: 19, offset: 0.4 } });
    expect(win.scrollY).toBe(6000);
    expect(posted).toEqual([{ type: 'restored', key: 'w1:7' }]);
    win.scrollTo(0, 6100);
    expect(api.tdmReportedPosition()).toMatchObject({ anchor: { seg: 61 }, moved: true });
  });

  test('a tap before the page has come to rest keeps nothing from its place', () => {
    const position = { key: 'w1:7', progress: 0, anchor: { seg: 3, offset: 0 } };
    const early = load(paragraphs(20));
    early.api.tdmUserTookOver();
    early.api.tdmRestorePosition(position);
    expect(early.win.scrollY).toBe(299);

    // Pictures come in after the tap, and push the text down.
    const late = load(paragraphs(20), { readyState: 'loading' });
    late.api.tdmRestorePosition(position);
    late.api.tdmUserTookOver();
    late.grow(200);
    late.win.listeners.load();
    expect(late.win.scrollY).toBe(599);
  });

  test('while images load: re-applies, then acknowledges after load', () => {
    const still = load(paragraphs(20), { readyState: 'loading' });
    const position = { key: 'w1:7', progress: 0, anchor: { seg: 3, offset: 0 } };
    still.api.tdmRestorePosition(position);
    expect(still.posted).toEqual([]);
    still.win.scrollTo(0, 0);
    still.win.listeners.load();
    expect(still.win.scrollY).toBe(299);
    expect(still.posted).toEqual([{ type: 'restored', key: 'w1:7' }]);

    const moved = load(paragraphs(20), { readyState: 'loading' });
    moved.api.tdmRestorePosition(position);
    moved.win.scrollTo(0, 1000);
    moved.api.tdmUserTookOver(); // acknowledges at once: saving must not wait for images
    expect(moved.posted).toEqual([{ type: 'restored', key: 'w1:7' }]);
    moved.api.tdmRestorePosition(position); // duplicate send: no scroll
    moved.win.listeners.load();
    expect(moved.win.scrollY).toBe(1000);
    expect(moved.posted.length).toBe(2);
  });

  test('a duplicate restore before images load neither scrolls nor acknowledges early', () => {
    const { win, api, posted } = load(paragraphs(20), { readyState: 'loading' });
    const position = { key: 'w1:7', progress: 0, anchor: { seg: 3, offset: 0 } };
    api.tdmRestorePosition(position);
    win.scrollTo(0, 700);
    api.tdmRestorePosition(position);
    expect(win.scrollY).toBe(700);
    expect(posted).toEqual([]);
  });
});

describe('a change of the page width', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('keeps the paragraph at the top, and the anchor that is reported', () => {
    const { win, api, resize } = load(paragraphs(40), { scrollY: 1050 });
    const before = api.tdmReportedPosition();
    resize(1000, 40);
    jest.runAllTimers();
    expect(api.tdmCurrentPosition().anchor.seg).toBe(before.anchor.seg);
    expect(api.tdmReportedPosition().anchor).toEqual(before.anchor);
    resize(400, 100);
    jest.runAllTimers();
    expect(win.scrollY).toBeCloseTo(1050, 5);
  });

  test.each([30, 150, 250, 390, 600])('puts the place back when iOS moves the page %i ms later', delay => {
    const { win, api, resize } = load(paragraphs(40), { scrollY: 1050 });
    api.tdmReportedPosition();
    resize(1000, 40);
    const place = win.scrollY;
    jest.advanceTimersByTime(delay);
    win.scrollTo(0, 0);
    api.tdmScrolling();
    jest.advanceTimersByTime(50);
    api.tdmReportedPosition(); // the page's own report after a scroll
    jest.runAllTimers();
    expect(win.scrollY).toBe(place);
    expect(api.tdmReportedPosition().anchor.seg).toBe(10);
  });

  test('a turn in the middle of a fling moves nothing', () => {
    const { win, api, resize } = load(paragraphs(40), { scrollY: 200 });
    api.tdmReportedPosition();
    api.tdmScrolling();
    win.scrollTo(0, 2000);
    jest.advanceTimersByTime(300);
    resize(1000, 40);
    jest.runAllTimers();
    expect(win.scrollY).toBe(2000);
  });

  test('a paragraph that grew is held by its new height', () => {
    const { win, api, resize, grow } = load(paragraphs(40), { scrollY: 80 });
    api.tdmReportedPosition();
    grow(200);
    api.tdmHeightsChanged();
    resize(1000, 100);
    expect(Math.abs(win.scrollY - 40)).toBeLessThan(1);
  });

  test('stops as soon as the reader moves', () => {
    const { win, api, resize } = load(paragraphs(40), { scrollY: 1050 });
    api.tdmReportedPosition();
    resize(1000, 40);
    api.tdmUserTookOver();
    win.scrollTo(0, 700);
    jest.runAllTimers();
    expect(win.scrollY).toBe(700);
    expect(api.tdmReportedPosition().anchor.seg).toBe(17);
  });

  test('the start stays the start and the end stays the end', () => {
    const start = load(paragraphs(40), { scrollY: 0 });
    start.api.tdmReportedPosition();
    start.resize(1000, 40);
    expect(start.win.scrollY).toBe(0);

    const end = load(paragraphs(40), { scrollY: 3700 });
    end.api.tdmReportedPosition();
    end.resize(1000, 40);
    jest.runAllTimers();
    expect(end.win.scrollY).toBe(1300);
    // The anchor of the old width would open the chapter before its end.
    const { progress, anchor } = end.api.tdmReportedPosition();
    expect(progress).toBe(1);
    expect(anchor.seg).toBe(32);
  });

  // An iPhone turned back upright: the last width arrives after the last resize event.
  test('a width that changes after the resize event is taken over', () => {
    const { win, api, resize, grow } = load(paragraphs(40), { scrollY: 1050 });
    api.tdmReportedPosition();
    resize(1000, 40);
    jest.advanceTimersByTime(300);
    win.innerWidth = 420;
    grow(90);
    jest.runAllTimers();
    expect(api.tdmReportedPosition().anchor.seg).toBe(10);

    api.tdmUserTookOver();
    win.scrollTo(0, 1845);
    expect(api.tdmReportedPosition().anchor.seg).toBe(20);
  });

  test('a scroll by the reader counts even if no resize event came', () => {
    const { win, api, grow, resize } = load(paragraphs(40), { scrollY: 1050 });
    api.tdmReportedPosition();
    win.innerWidth = 1000;
    grow(40);
    api.tdmUserTookOver();
    win.scrollTo(0, 805);
    expect(api.tdmReportedPosition().anchor.seg).toBe(20);
    jest.runAllTimers();
    expect(win.scrollY).toBe(805);
    // The next turn starts from there, not from the place before.
    resize(400, 100);
    jest.runAllTimers();
    expect(api.tdmCurrentPosition().anchor.seg).toBe(20);
  });

  test('without a resize event and without the reader, the place is put back', () => {
    const { win, api, grow } = load(paragraphs(40), { scrollY: 1050 });
    api.tdmReportedPosition();
    win.innerWidth = 1000;
    grow(40);
    expect(api.tdmReportedPosition()).toBeNull(); // iOS moved the page
    jest.runAllTimers();
    expect(api.tdmReportedPosition().anchor.seg).toBe(10);
  });

  test('a tap that scrolls nothing is not a move: the place is still put back', () => {
    const { win, api, grow } = load(paragraphs(40), { scrollY: 1050 });
    api.tdmReportedPosition();
    api.tdmUserTookOver();
    win.listeners.touchend();
    win.innerWidth = 1000;
    grow(40);
    expect(api.tdmReportedPosition()).toBeNull(); // iOS moved the page
    jest.runAllTimers();
    expect(api.tdmReportedPosition().anchor.seg).toBe(10);
  });

  test('nothing is reported between two widths, or moved when only the height changes', () => {
    const { win, api, resize } = load(paragraphs(40), { scrollY: 1050 });
    api.tdmReportedPosition();
    win.innerWidth = 1000;
    expect(api.tdmReportedPosition()).toBeNull();
    win.innerWidth = 400;
    win.innerHeight = 200;
    resize(400, 100);
    expect(win.scrollY).toBe(1050);
  });

  test('a translation that arrives while the width settles does not move the reader', () => {
    jest.useFakeTimers();
    const { win, api, resize, grow } = load(paragraphs(20), { scrollY: 450 });
    api.tdmReportedPosition();
    resize(700, 100);
    // Half of block 4 is above the screen. It grows from 100 to 300 at its end.
    api.tdmHeightsWillChange();
    expect(win.scrollY).toBe(450);
    grow(300);
    win.scrollY = 4 * 300 + 50;
    api.tdmHeightsChanged();
    jest.advanceTimersByTime(1000);
    expect(Math.abs(win.scrollY - 1250)).toBeLessThan(2);
    jest.useRealTimers();
  });

  test('a window that changes right after a place was restored keeps that place', () => {
    const { win, api, resize } = load(paragraphs(40));
    api.tdmReportedPosition(); // the top, before the place arrives
    api.tdmRestorePosition({ key: 'w1:7', progress: 0.3, anchor: { seg: 20, offset: 0 } });
    resize(1000, 40);
    jest.runAllTimers();
    expect(Math.abs(win.scrollY - 20 * 40)).toBeLessThan(2);
    expect(api.tdmReportedPosition().anchor.seg).toBe(20);
  });

  test('the first report after a restored place reads it again', () => {
    const { win, api, grow } = load(paragraphs(40));
    api.tdmRestorePosition({ key: 'w1:7', progress: 0.3, anchor: { seg: 10, offset: 0.5 } });
    grow(120); // a font that arrives late
    const { anchor } = api.tdmReportedPosition();
    expect(anchor.seg * 120 + anchor.offset * 120).toBeCloseTo(win.scrollY + 1, 5);
  });

  test('a window that grows step by step at the end of the chapter keeps the place', () => {
    jest.useFakeTimers();
    const { win, api } = load(paragraphs(20), { scrollY: 1450 });
    const before = api.tdmReportedPosition();
    win.scrollTo = (_x, y) => {
      win.scrollY = Math.min(y, 2000 - win.innerHeight);
    };
    for (const height of [500, 650, 800, 900, 700, 500, 300]) {
      win.innerHeight = height;
      win.scrollY = Math.min(win.scrollY, 2000 - height);
      api.tdmScrolling();
      jest.advanceTimersByTime(60);
      win.listeners.resize();
    }
    expect(Math.abs(win.scrollY - 1450)).toBeLessThan(2);
    expect(api.tdmReportedPosition().anchor).toEqual(before.anchor);
    jest.useRealTimers();
  });

  test('a higher window that reaches the end of the chapter gives the place back when it is lower again', () => {
    const { win, api } = load(paragraphs(20), { scrollY: 1450 });
    const before = api.tdmReportedPosition();
    win.innerHeight = 900;
    win.scrollY = 1100; // what the browser does: 2000 - 900
    api.tdmScrolling();
    win.scrollTo = (_x, y) => {
      win.scrollY = Math.min(y, 2000 - win.innerHeight);
    };
    win.listeners.resize();
    expect(api.tdmReportedPosition().progress).toBe(1);
    win.innerHeight = 300;
    win.listeners.resize();
    expect(Math.abs(win.scrollY - 1450)).toBeLessThan(2);
    expect(api.tdmReportedPosition().anchor).toEqual(before.anchor);
  });

  test.each([['before', true], ['after', false]])('a window that gets higher at the end of the chapter is no move of the reader (the page goes along %s the event)', (_name, before) => {
    const { win, api } = load(paragraphs(20), { scrollY: 1700 });
    api.tdmReportedPosition();
    for (const height of [340, 500]) {
      win.innerHeight = height;
      if (before) win.scrollY = 2000 - height; // what the browser does
      win.listeners.resize();
      win.scrollY = 2000 - height;
      api.tdmScrolling();
      expect(api.tdmReportedPosition()).toMatchObject({ progress: 1, moved: false });
    }
    win.scrollY -= 10;
    api.tdmScrolling();
    expect(api.tdmReportedPosition()).toMatchObject({ moved: true });
  });

  test('nor where a key or the wheel had nothing left to scroll there before, in a window that is dragged higher', () => {
    jest.useFakeTimers();
    const { win, api } = load(paragraphs(20), { scrollY: 1700 });
    api.tdmReportedPosition();
    win.listeners.wheel();
    for (let height = 310; height <= 600; height += 10) {
      win.innerHeight = height;
      win.scrollY = 2000 - height; // what the browser does
      win.listeners.resize();
      api.tdmScrolling();
      jest.advanceTimersByTime(16);
    }
    expect(api.tdmReportedPosition()).toMatchObject({ progress: 1, moved: false });
    jest.useRealTimers();
  });

  test.each([['before', true], ['after', false]])('nor a little before the end, and the place comes back with the lower window (the page goes along %s the event)', (_name, before) => {
    jest.useFakeTimers();
    const { win, api } = load(paragraphs(20), { scrollY: 1680 });
    const goTo = (_x, y) => { win.scrollY = Math.min(y, 2000 - win.innerHeight); };
    win.scrollTo = goTo;
    const { anchor } = api.tdmReportedPosition();
    win.listeners.wheel();
    for (let height = 310; height <= 600; height += 10) {
      win.innerHeight = height;
      if (before) goTo(0, win.scrollY); // what the browser does
      win.listeners.resize();
      goTo(0, win.scrollY);
      api.tdmScrolling();
      jest.advanceTimersByTime(16);
    }
    expect(api.tdmReportedPosition()).toMatchObject({ progress: 1, moved: false });
    win.innerHeight = 300;
    win.listeners.resize();
    expect(api.tdmReportedPosition()).toMatchObject({ anchor, moved: false });
    expect(Math.abs(win.scrollY - 1680)).toBeLessThan(2);
    jest.useRealTimers();
  });

  test('but a fling to the end is one, also in a window that gets higher meanwhile', () => {
    jest.useFakeTimers();
    const { win, api } = load(paragraphs(20), { scrollY: 1000 });
    api.tdmReportedPosition();
    win.listeners.wheel();
    for (let height = 310; height <= 600; height += 10) {
      win.innerHeight = height;
      win.scrollY = Math.min(win.scrollY + 40, 2000 - height);
      win.listeners.resize();
      api.tdmScrolling();
      jest.advanceTimersByTime(16);
    }
    expect(api.tdmReportedPosition()).toMatchObject({ progress: 1, moved: true });
    jest.useRealTimers();
  });
});

describe('a change of the text on an open page', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  // One block of 3000: lines of 10 letters, the first 100 of them of dialogue. `perLine` is how many
  // letters of the rest fit into a line, so that both parts grow differently.
  function oneBlock(scrollY) {
    const page = load([{ tag: 'DIV', text: 'x' }], { scrollY });
    const text = { nodeType: 3, isConnected: true };
    let perLine = 10;
    let LINE = 20;
    const lineOf = letter => (letter < 1000 ? Math.floor(letter / 10) : 100 + Math.floor((letter - 1000) / perLine));
    const height = () => LINE * (lineOf(1999) + 1);
    page.win.scrollTo = (_x, y) => {
      page.win.scrollY = Math.max(0, y);
    };
    page.win.scrollBy = (_x, y) => page.win.scrollTo(0, page.win.scrollY + y);
    page.grow(height());
    const [block] = page.api.tdmBlocks();
    block.contains = node => node === text;
    const asked = [];
    page.doc.caretRangeFromPoint = (x, y) => {
      asked.push([x, y]);
      const line = Math.floor((y + page.win.scrollY) / LINE);
      // The line at the top is an empty one.
      if (y === 1) return { startContainer: block, startOffset: 0 };
      const range = {
        startContainer: text,
        startOffset: line < 100 ? line * 10 + 5 : 1000 + (line - 100) * perLine + 5,
        setStart: (_node, at) => { range.startOffset = at; },
        setEnd() {},
        getBoundingClientRect: () => ({ top: LINE * lineOf(range.startOffset) - page.win.scrollY, height: LINE }),
      };
      return range;
    };
    const wrap = letters => page.win.tdmChangeText(() => {
      perLine = letters;
      page.grow(height());
    });
    const line = high => page.win.tdmChangeText(() => {
      LINE = high;
      page.grow(height());
    });
    return { ...page, wrap, line, asked, topLetter: () => page.doc.caretRangeFromPoint(0, 10).startOffset };
  }

  test('in a block higher than the window the letter at the top stays there, change after change', () => {
    const { win, api, wrap, asked, topLetter } = oneBlock(2400);
    api.tdmReportedPosition();
    const before = topLetter();
    wrap(5);
    expect(topLetter()).toBe(before);
    expect(win.scrollY).toBe(2000 + 20 * 40);
    jest.runAllTimers();
    const looked = asked.length;
    for (const letters of [4, 7, 3, 10]) wrap(letters);
    expect(asked).toHaveLength(looked);
    expect(win.scrollY).toBe(2400);
  });

  test('another share of that block is above it then, which is told as a new place of the same text', () => {
    const { win, api, wrap } = oneBlock(2400);
    const before = api.tdmReportedPosition();
    expect(before.anchor.offset).toBeCloseTo(2400 / 4000, 2);
    wrap(5);
    jest.runAllTimers();
    const after = api.tdmReportedPosition();
    expect(after.moved).toBe('text');
    expect(after.anchor.offset).toBeCloseTo(2800 / 6000, 2);
    // By a finger, and back to where the script had put the page: the reader's own place.
    api.tdmUserTookOver();
    win.scrollY = 2900;
    win.tdmChangeTextAtRest(() => {});
    win.scrollY = win.scrollY + 1;
    jest.runAllTimers();
    expect(api.tdmReportedPosition().moved).toBe(true);
  });

  test('in larger letters the line at the top begins further above', () => {
    const page = oneBlock(2408);
    page.api.tdmReportedPosition();
    page.line(50);
    expect(page.win.scrollY).toBe(120 * 50 + 20);
    page.line(10);
    expect(page.win.scrollY).toBe(120 * 10 + 4);
  });

  test('the top of such a block stays the top, and is no new place', () => {
    const { win, api, wrap, asked } = oneBlock(0);
    api.tdmReportedPosition();
    wrap(5);
    jest.runAllTimers();
    expect(asked).toEqual([]);
    expect(win.scrollY).toBe(0);
    expect(api.tdmReportedPosition().moved).toBe(false);
  });

  test('after the reader has moved, it is another letter', () => {
    const { win, api, wrap } = oneBlock(2400);
    api.tdmReportedPosition();
    wrap(5);
    api.tdmUserTookOver();
    win.scrollY = 3000;
    api.tdmReportedPosition();
    wrap(10);
    expect(win.scrollY).toBe(2500);
  });

  test('at the end of a chapter the paragraph at the top stays, not the end', () => {
    const { win, api, grow } = load(paragraphs(20), { scrollY: 1700 });
    expect(api.tdmReportedPosition().progress).toBe(1);
    win.tdmChangeText(() => grow(150));
    expect(win.scrollY).toBeCloseTo(17 * 150 + 0.5, 1);
    jest.runAllTimers();
    // Turned then, it does not go to the end either.
    win.innerWidth = 700;
    grow(100);
    win.listeners.resize();
    expect(win.scrollY).toBeCloseTo(1700, 0);
  });

  test('one that comes by itself waits until no finger is on the page and nothing moves', () => {
    const { win, api } = load(paragraphs(20), { scrollY: 450 });
    const change = jest.fn();
    win.listeners.touchstart();
    win.tdmChangeTextAtRest(change);
    jest.advanceTimersByTime(1000);
    api.tdmScrolling();
    win.listeners.touchend({ touches: [] });
    jest.advanceTimersByTime(1000);
    expect(change).not.toHaveBeenCalled();
    api.tdmReportedPosition();
    jest.advanceTimersByTime(200);
    expect(change).toHaveBeenCalledTimes(1);
    win.tdmChangeTextAtRest(change);
    expect(change).toHaveBeenCalledTimes(2);
  });
});
