import { positionScript } from '../main/reader/positionScript';

// Runs the injected script against stub blocks: visible block i spans
// [i*100, i*100+100) in document coordinates; viewport 300 px.
function load(specs, { scrollY = 0, readyState = 'complete' } = {}) {
  const posted = [];
  const win = {
    scrollY,
    innerHeight: 300,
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
  const elements = specs.map(spec => {
    const visible = spec.hidden !== true;
    const y = visible ? row++ * 100 : 0;
    const el = {
      tagName: spec.tag || 'P',
      parentElement: root,
      firstChild: spec.text === undefined ? null : { nodeType: 3, nodeValue: spec.text, nextSibling: null },
      querySelector: () => (spec.hasBlockInside ? {} : null),
      getClientRects: () => (visible ? [1] : []),
      getBoundingClientRect: () =>
        visible
          ? { top: y - win.scrollY, bottom: y + 100 - win.scrollY, height: 100 }
          : { top: 0, bottom: 0, height: 0 },
    };
    return el;
  });
  specs.forEach((spec, i) => {
    if (spec.parent !== undefined) elements[i].parentElement = elements[spec.parent];
  });
  const doc = { readyState, getElementById: () => root, body: { scrollHeight: row * 100 } };
  const api = new Function(
    'window',
    'document',
    `${positionScript('w1:7')}
     return { tdmCurrentPosition, tdmRestorePosition, tdmBlocks, tdmUserTookOver, setMoved: v => { tdmUserMoved = v; } };`,
  )(win, doc);
  return { win, api, posted, doc };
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
    moved.api.tdmRestorePosition(position);
    expect(moved.win.scrollY).toBe(0);
    expect(moved.posted).toEqual([{ type: 'restored', key: 'w1:7' }]);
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
