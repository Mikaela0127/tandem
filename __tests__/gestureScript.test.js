/* eslint-disable no-new-func -- the script is a source string; the tests load it as the web view would */
import { gestureOptionsJs, gestureScript, tapAction } from '../main/reader/gestureScript';

jest.useFakeTimers();

const WIDTH = 400;
const HEIGHT = 800;

// A piece of the page inside another one. closest() knows lists of tag names, attributes and how
// they begin.
function el(tagName, parent = null, { attributes = {}, wide = false, more = 0, overflow = '', height = 40 } = {}) {
  const matches = selector => {
    const [, tag, attribute, start = ''] = /^(\w*)(?:\[([\w-]+)(?:\^="(.*)")?\])?$/.exec(selector.trim());
    return (
      (!tag || tagName === tag.toUpperCase()) &&
      (!attribute || (attribute in attributes && attributes[attribute].startsWith(start)))
    );
  };
  const node = {
    tagName,
    parentElement: parent,
    clientWidth: 360,
    scrollWidth: wide ? 900 : 360,
    clientHeight: height,
    scrollHeight: height + more,
    scrollTop: 0,
    looks: { overflowX: overflow.split(' ')[0], overflowY: overflow.split(' ').at(-1) },
    style: {},
    getBoundingClientRect: () => ({ height }),
    getAttribute: name => attributes[name],
    scrollIntoView: jest.fn(),
    closest: list => (list.split(',').some(matches) ? node : parent?.closest(list) ?? null),
  };
  return node;
}
const link = (parent, href = '/works/1') =>
  Object.assign(el('A', parent, { attributes: { href } }), { href: new URL(href, 'https://archiveofourown.org').href });

// Runs the script on a page that is `height` high in a window of 400 x 800, scrolled to `scrollY`.
function page({ height = 3000, scrollY = 0, width = WIDTH, calm = false, gestures = { previous: true, next: true, pinch: true } } = {}) {
  const posted = [];
  const scrolls = [];
  const listeners = {};
  const selection = { isCollapsed: true };
  const listen = (name, listener, options) => {
    (listeners[name] ??= []).push({ listener, options });
  };
  const window = {
    scrollY,
    innerWidth: width,
    innerHeight: HEIGHT,
    tdmGestures: gestures,
    ReactNativeWebView: { postMessage: message => posted.push(JSON.parse(message)) },
    addEventListener: listen,
    getSelection: () => selection,
    getComputedStyle: node => node.looks,
    matchMedia: () => ({ matches: calm }),
    scrollTo: (...place) => scrolls.push(place.length < 2 ? place[0] : { top: place[1], behavior: 'auto' }),
  };
  const document = {
    body: el('BODY'),
    documentElement: { scrollWidth: width, style: { scrollBehavior: '' } },
    addEventListener: listen,
    getElementById: () => null,
    getElementsByName: () => [],
  };
  Object.assign(document.body, { style: {}, scrollHeight: height });
  const took = { over: jest.fn(), scrolls: jest.fn() };
  const translation = { suppressClick: false };
  const { scrollBy, appScrolls } = new Function(
    'window',
    'document',
    'tdmUserTookOver',
    'tdmReaderScrolls',
    'tdmMaxScroll',
    'tdmAppScrolls',
    'tdmTarget',
    'tdmTr',
    `${gestureScript}; return { scrollBy: tdmScrollBy, appScrolls: tdmAppScrolls };`,
  )(window, document, took.over, took.scrolls, () => Math.max(0, height - HEIGHT), null, null, translation);
  // Hands the script an event and returns whether the page's own answer to it was held back.
  const send = (name, event = {}) => {
    const preventDefault = jest.fn();
    listeners[name].forEach(({ listener }) => listener({ ...event, preventDefault }));
    return preventDefault.mock.calls.length > 0;
  };
  const text = el('P', document.body);
  const finger = ([x, y]) => ({ clientX: x, clientY: y });
  const reader = {
    posted,
    scrolls,
    listeners,
    took,
    selection,
    window,
    document,
    text,
    translation,
    scrollBy,
    appScrolls,
    send,
    style: document.body.style,
    wait: ms => jest.advanceTimersByTime(ms),
    // The page has moved there.
    scrolled: y => {
      window.scrollY = y;
      send('scroll');
    },
    // Fingers that come down in the same moment; `others` are there already.
    down: (points, { target = text, others = [] } = {}) =>
      send('touchstart', { target, touches: [...others, ...points].map(finger), changedTouches: points.map(finger) }),
    move: (points, cancelable = true) => send('touchmove', { touches: points.map(finger), cancelable }),
    up: (left = []) => send('touchend', { touches: left.map(finger) }),
    click: (x, y = 400, target = text) => send('click', { target, clientX: x, clientY: y }),
    tap: (x, { target = text, held = 60 } = {}) => {
      reader.down([[x, 400]], { target });
      reader.wait(held);
      reader.up();
      return reader.click(x, 400, target);
    },
  };
  return reader;
}

const atTheEnd = { height: 3000, scrollY: 2200 };
const zones = posted => posted.map(({ zone }) => zone);

describe('a tap', () => {
  test('tells where it was: the sides are 30 % of the page', () => {
    const { tap, posted } = page({ scrollY: 1000 });
    [119, 121, 200, 279, 281].forEach(x => expect(tap(x)).toBe(true));
    expect(zones(posted)).toEqual(['left', 'middle', 'middle', 'middle', 'right']);
    expect(posted[0]).toEqual({ type: 'tap', zone: 'left', atStart: false, atEnd: false, rested: false });
  });

  test('on a large window the sides are no more than 220 pixels', () => {
    const { tap, posted } = page({ width: 1200 });
    [219, 221, 979, 981].forEach(x => tap(x));
    expect(zones(posted)).toEqual(['left', 'middle', 'middle', 'right']);
  });

  test.each([
    ['a button', text => el('BUTTON', text)],
    ['a field', text => el('INPUT', text)],
    ['the label of a field', text => el('LABEL', text)],
    ['the line that opens the details', text => el('SUMMARY', el('DETAILS', text))],
    ['bold text in that line', text => el('B', el('SUMMARY', el('DETAILS', text)))],
    ['a video', text => el('VIDEO', text)],
    ["the translation's own controls", text => el('SPAN', text, { attributes: { 'data-tdm-action': 'retry' } })],
  ])('on %s is left to the page', (_, target) => {
    const { tap, posted, text } = page();
    expect(tap(200, { target: target(text) })).toBe(false);
    expect(posted).toEqual([]);
  });

  test.each([
    ['a link', text => link(text), 'https://archiveofourown.org/works/1'],
    ['italic text in a link', text => el('EM', link(text, 'https://e.example/a#b')), 'https://e.example/a#b'],
  ])('on %s tells the app where it leads, and the page stays', (_, target, url) => {
    const { tap, posted, text } = page();
    expect(tap(200, { target: target(text) })).toBe(true);
    expect(posted).toEqual([{ type: 'link', url }]);
  });

  test('on a link to a note goes to the note, by its id or its name', () => {
    const { tap, posted, text, document, took } = page();
    const [byId, byName] = [el('P'), el('A')];
    document.getElementById = id => (id === 'note 1' ? byId : null);
    document.getElementsByName = name => (name === 'back1' ? [byName] : []);
    expect(tap(200, { target: el('SUP', link(text, '#note%201')) })).toBe(true);
    expect(byId.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(took.scrolls).toHaveBeenCalledTimes(1);
    expect(tap(200, { target: link(text, '#back1') })).toBe(true);
    expect(byName.scrollIntoView).toHaveBeenCalledTimes(1);
    // One that leads nowhere does not leave the chapter either.
    expect(tap(200, { target: link(text, '#') })).toBe(true);
    expect(posted).toEqual([]);
  });

  test('on a link to a name with a percent sign finds it as it is written', () => {
    const { tap, text, document } = page();
    const places = { '100%': el('A'), 'note%201': el('A') };
    document.getElementsByName = name => (places[name] ? [places[name]] : []);
    Object.keys(places).forEach(name => tap(200, { target: link(text, `#${name}`) }));
    expect(tap(200, { target: link(text, '#50%') })).toBe(true); // leads nowhere
    Object.values(places).forEach(place => expect(place.scrollIntoView).toHaveBeenCalledTimes(1));
  });

  test('on a link to notes higher than the window goes to where they begin', () => {
    const { tap, text, document } = page();
    const goTo = height => {
      const place = el('DIV', null, { height });
      document.getElementById = () => place;
      tap(200, { target: link(text, '#chapter_1_endnotes') });
      return [...place.scrollIntoView.mock.calls.flat(), place.style];
    };
    expect(goTo(600)).toEqual([{ block: 'center' }, {}]);
    expect(goTo(1500)).toEqual([{ block: 'start' }, { scrollMarginTop: '100px' }]);
  });

  test('on a name in the text that is no link, and on the opened details, counts as one on the text', () => {
    const { tap, posted, text } = page();
    expect(tap(200, { target: el('A', text) })).toBe(true);
    expect(tap(200, { target: el('P', el('DETAILS', text)) })).toBe(true);
    expect(posted).toHaveLength(2);
  });

  test('says whether the page stands at its beginning or end, and has rested there', () => {
    const reader = page({ scrollY: 4 });
    reader.tap(300);
    expect(reader.posted.pop()).toMatchObject({ atStart: true, atEnd: false });
    reader.wait(1000);
    reader.scrolled(2196);
    reader.wait(300);
    reader.tap(300);
    expect(reader.posted.pop()).toMatchObject({ atStart: false, atEnd: true, rested: false });
    // Nor is it at rest between quick taps: none of them, however many, leaves the chapter.
    reader.wait(300);
    reader.tap(300);
    expect(reader.posted.pop()).toMatchObject({ atEnd: true, rested: false });
    reader.wait(400);
    reader.tap(300);
    expect(reader.posted.pop()).toMatchObject({ atEnd: true, rested: true });
  });

  test('a chapter shorter than the window is at both ends, and rests from when it came', () => {
    const { tap, wait, posted } = page({ height: 500 });
    tap(300, { held: 50 });
    wait(400);
    tap(300);
    expect(posted).toMatchObject([
      { atStart: true, atEnd: true, rested: false },
      { atStart: true, atEnd: true, rested: true },
    ]);
  });

  test('a long one is none at a side, nor is a click that no finger made', () => {
    const { tap, click, wait, posted } = page();
    tap(300, { held: 700 });
    wait(5000);
    click(0, 0);
    expect(zones(posted)).toEqual(['middle', 'middle']);
  });

  test('that takes a selection away, or ends with one, does nothing else', () => {
    const { down, up, click, wait, tap, selection, posted } = page();
    selection.isCollapsed = false;
    down([[300, 400]]);
    wait(60);
    up();
    selection.isCollapsed = true; // the browser has taken it away before the click
    click(300);
    expect(posted).toEqual([]);
    wait(1000);
    tap(300);
    expect(posted).toHaveLength(1);
    selection.isCollapsed = false;
    click(300);
    expect(posted).toHaveLength(1);
  });

  test('the same for the button of a mouse, which sends no touch', () => {
    const { send, click, wait, selection, posted } = page();
    selection.isCollapsed = false;
    send('mousedown');
    selection.isCollapsed = true;
    wait(80);
    click(300);
    expect(posted).toEqual([]);
    wait(2000);
    send('mousedown');
    wait(80);
    click(300);
    expect(zones(posted)).toEqual(['right']);
  });

  test('that stops what a finger has left moving is none', () => {
    const { down, move, up, scrolled, wait, tap, posted } = page();
    down([[200, 600]]);
    move([[200, 500]]);
    scrolled(100);
    up();
    for (let i = 0; i < 10; i++) {
      wait(16);
      scrolled(200 + 50 * i);
    }
    wait(16);
    tap(300);
    expect(posted).toEqual([]);
    wait(500);
    tap(300);
    expect(posted).toHaveLength(1);
  });

  test("while the app's own scrolling runs is one", () => {
    const { scrollBy, scrolled, wait, tap, posted } = page();
    scrollBy({ pages: 0.88 });
    wait(100);
    scrolled(200);
    wait(16);
    tap(300);
    expect(zones(posted)).toEqual(['right']);
  });
});

describe('scrolling by a screen', () => {
  const tops = scrolls => scrolls.map(({ top }) => top);

  test('goes on and back by a part of the window', () => {
    const { scrollBy, scrolls, took, wait } = page({ scrollY: 1000 });
    scrollBy({ pages: 0.5 });
    expect(scrolls).toEqual([{ top: 1400, behavior: 'smooth' }]);
    expect(took.scrolls).toHaveBeenCalledTimes(1);
    wait(1000); // and the page has not moved
    scrollBy({ pages: -0.5 });
    expect(scrolls[1].top).toBe(600);
  });

  test('what comes on the way there is added, in both directions, and stays within the chapter', () => {
    const { scrollBy, scrolls, scrolled, wait } = page({ height: 2700 });
    scrollBy({ pages: 1 });
    wait(100);
    scrolled(300);
    scrollBy({ pages: 1 });
    wait(100);
    scrolled(700);
    scrollBy({ pages: 1 });
    scrollBy({ pages: 1 });
    scrollBy({ pages: -1 });
    expect(tops(scrolls)).toEqual([800, 1600, 1900, 1900, 1100]);
  });

  test('once there, the next one counts from the page', () => {
    const { scrollBy, scrolls, scrolled, wait } = page();
    scrollBy({ pages: 1 });
    wait(200);
    scrolled(799);
    scrolled(1200); // by something else
    scrollBy({ pages: 1 });
    expect(tops(scrolls)).toEqual([800, 2000]);
  });

  test('so it does after a finger has moved the page', () => {
    const { scrollBy, scrolls, scrolled, down, move } = page();
    scrollBy({ pages: 1 });
    scrolled(300);
    down([[200, 500]]);
    move([[200, 450]]);
    scrolled(350);
    scrollBy({ pages: 1 });
    expect(tops(scrolls)).toEqual([800, 1150]);
  });

  test('the text is told to wait meanwhile', () => {
    const { scrollBy, appScrolls, scrolled, wait } = page();
    expect(appScrolls()).toBe(false);
    scrollBy({ pages: 1 });
    expect(appScrolls()).toBe(true);
    scrolled(799);
    expect(appScrolls()).toBe(false);
    // A finger has stopped it on its way.
    scrollBy({ pages: 1 });
    scrolled(1000);
    wait(599);
    expect(appScrolls()).toBe(true);
    wait(1);
    expect(appScrolls()).toBe(false);
  });

  test('to the beginning and to the end', () => {
    const { scrollBy, scrolls } = page({ scrollY: 1000 });
    scrollBy({ end: 'bottom' });
    scrollBy({ end: 'top' });
    expect(tops(scrolls)).toEqual([2200, 0]);
  });

  test('a key that is held, and reduced motion, move the page at once', () => {
    const held = page();
    held.scrollBy({ pages: 0.2, held: true });
    expect(held.scrolls).toEqual([{ top: 160, behavior: 'auto' }]);
    const calm = page({ calm: true });
    calm.scrollBy({ pages: 0.5 });
    calm.window.scrollY = 400;
    calm.scrollBy({ pages: 0.5 });
    expect(calm.scrolls).toEqual([{ top: 400, behavior: 'auto' }, { top: 800, behavior: 'auto' }]);
  });
});

describe('pulling further at the end of the chapter', () => {
  test('moves the page with the finger and tells how far; letting go puts it back', () => {
    const { down, move, up, posted, style } = page(atTheEnd);
    down([[200, 600]]);
    expect(style.transition).toBe('none');
    expect(move([[200, 500]])).toBe(true);
    expect(style.transform).toBe('translateY(-40px)');
    move([[210, 400]]);
    expect(style.transform).toBe('translateY(-80px)');
    up();
    expect(style.transform).toBe('');
    expect(style.transition).toBe('transform 0.25s ease-out');
    expect(posted).toEqual([
      { type: 'pull', distance: 100 },
      { type: 'pull', distance: 200 },
      { type: 'pullEnd', distance: 200 },
    ]);
  });

  test('five pixels before the end is the end', () => {
    const { down, move, posted } = page({ height: 3000, scrollY: 2195 });
    down([[200, 600]]);
    expect(move([[200, 590]])).toBe(true);
    expect(posted).toEqual([{ type: 'pull', distance: 10 }]);
  });

  test('a chapter shorter than the window is always at its end', () => {
    const { down, move, posted } = page({ height: 500 });
    down([[200, 600]]);
    expect(move([[200, 500]])).toBe(true);
    expect(posted).toEqual([{ type: 'pull', distance: 100 }]);
  });

  test('before the end the page scrolls and nothing is told', () => {
    const { down, move, up, posted, style } = page({ height: 3000, scrollY: 2100 });
    down([[200, 600]]);
    expect(move([[200, 400]])).toBe(false);
    up();
    expect(style.transform).toBeUndefined();
    expect(posted).toEqual([]);
  });

  test('a finger that scrolls to the end does not pull there: that takes a new touch', () => {
    const { down, move, up, scrolled, posted } = page({ height: 3000, scrollY: 2100 });
    down([[200, 700]]);
    move([[200, 650]]);
    scrolled(2200);
    expect(move([[200, 300]])).toBe(false);
    up();
    expect(posted).toEqual([]);
  });

  test('in a box of the work that scrolls, the finger first reads that to its end', () => {
    const { down, move, up, posted, text } = page(atTheEnd);
    const log = el('DIV', text, { more: 900, overflow: 'hidden auto' });
    const pull = target => {
      down([[200, 600]], { target });
      move([[200, 500]]);
      up();
      return posted.splice(0).length > 0;
    };
    expect(pull(el('P', log))).toBe(false);
    log.scrollTop = 899.5;
    expect(pull(el('P', log))).toBe(true);
    expect(pull(el('P', el('DIV', text, { more: 900 })))).toBe(true); // it only hangs over
  });

  test('a finger that was held until the menu of the paragraph came does not pull', () => {
    const { down, move, up, posted, translation } = page(atTheEnd);
    down([[200, 600]]);
    translation.suppressClick = true;
    expect(move([[200, 400]])).toBe(false);
    up();
    expect(posted).toEqual([]);
  });

  test('a pull whose end was never heard of is over with the next touch', () => {
    const { down, move, posted, style } = page(atTheEnd);
    down([[200, 600]]);
    move([[200, 400]]);
    posted.length = 0;
    down([[200, 600]]);
    expect(style).toEqual({ transition: 'none', transform: '' });
    expect(posted).toEqual([{ type: 'pullEnd', distance: 0 }]);
  });

  test('a finger that moves down at the end scrolls back', () => {
    const { down, move, up, posted } = page(atTheEnd);
    down([[200, 400]]);
    expect(move([[200, 500]])).toBe(false);
    up();
    expect(posted).toEqual([]);
  });

  test('moving back shortens the pull, to nothing at the least', () => {
    const { down, move, up, posted, style } = page(atTheEnd);
    down([[200, 600]]);
    move([[200, 400]]);
    move([[200, 650]]);
    expect(style.transform).toBe('translateY(0px)');
    up();
    expect(posted.slice(1)).toEqual([{ type: 'pull', distance: 0 }, { type: 'pullEnd', distance: 0 }]);
  });

  test('one pull is not counted into the next touch', () => {
    const { down, move, up, posted } = page(atTheEnd);
    down([[200, 600]]);
    move([[200, 400]]);
    up();
    posted.length = 0;
    down([[200, 600]]);
    up();
    expect(posted).toEqual([]);
  });

  test('a second finger calls it off', () => {
    const { down, move, up, posted, style } = page(atTheEnd);
    down([[200, 600]]);
    move([[200, 400]]);
    down([[100, 600]], { others: [[200, 400]] });
    expect(style.transform).toBe('');
    expect(posted.pop()).toEqual({ type: 'pullEnd', distance: 0 });
    move([[200, 300], [100, 500]]);
    up([[200, 300]]);
    move([[200, 100]]);
    up();
    expect(posted).toHaveLength(1);
  });
});

describe('a swipe', () => {
  test('to the left goes to the next chapter, and moves the page a little', () => {
    const { down, move, up, posted, style } = page({ scrollY: 1000 });
    down([[300, 400]]);
    expect(move([[296, 401]])).toBe(false);
    expect(move([[260, 405]])).toBe(true);
    expect(style.transform).toBe('translateX(-24px)');
    move([[200, 300]]); // it stays one, wherever the finger goes
    expect(style.transform).toBe('translateX(-60px)');
    up();
    expect(style.transform).toBe('');
    expect(posted).toEqual([
      { type: 'swipe', next: true, distance: 40 },
      { type: 'swipe', next: true, distance: 100 },
      { type: 'swipeEnd', next: true, distance: 100 },
    ]);
  });

  // Android tells of a finger once it is eight pixels away, in whatever direction.
  test('that is slanted is decided with the first move the web view tells of', () => {
    const { down, move, posted } = page({ scrollY: 1000 });
    down([[300, 400]]);
    expect(move([[294.5, 400]])).toBe(false);
    expect(move([[292.3, 403.2]])).toBe(true);
    expect(posted).toEqual([{ type: 'swipe', next: true, distance: expect.closeTo(7.7) }]);
  });

  test('to the right goes to the previous one; the page does not follow for ever', () => {
    const { down, move, up, posted, style } = page();
    down([[60, 400]]);
    move([[160, 400]]);
    expect(style.transform).toBe('translateX(60px)');
    move([[390, 400]]);
    expect(style.transform).toBe('translateX(120px)');
    up();
    expect(posted.pop()).toEqual({ type: 'swipeEnd', next: false, distance: 330 });
  });

  test('can be taken back, but does not become one to the other side', () => {
    const { down, move, up, posted } = page();
    down([[200, 400]]);
    move([[80, 400]]);
    move([[190, 400]]);
    move([[330, 400]]);
    up();
    expect(posted.map(({ next, distance }) => [next, distance])).toEqual([[true, 120], [true, 10], [true, 0], [true, 0]]);
  });

  test('works at the end of the chapter, where a finger that moves up pulls', () => {
    const { down, move, up, posted } = page(atTheEnd);
    down([[300, 400]]);
    move([[280, 396]]);
    up();
    down([[300, 400]]);
    move([[296, 380]]);
    up();
    expect(posted.map(({ type }) => type)).toEqual(['swipe', 'swipeEnd', 'pull', 'pullEnd']);
  });

  const starts = {
    'begins at the left edge': { from: [31, 400], to: [131, 400] },
    'begins at the right edge': { from: [369, 400], to: [269, 400] },
    'moves down more than half as much': { to: [260, 421] },
    'comes when the page scrolls already': { cancelable: false },
    'has rested first': { rested: 500 },
    'has no chapter to go to': { gestures: { previous: true, next: false, pinch: true } },
  };
  test.each(Object.entries(starts))('is none when the finger %s', (_, given) => {
    const { from = [300, 400], to = [260, 400], cancelable, rested = 0, ...options } = given;
    const { down, wait, move, up, posted, style } = page({ scrollY: 1000, ...options });
    down([from]);
    wait(rested);
    expect(move([to], cancelable)).toBe(false);
    move([[200, 400]]);
    up();
    expect(posted).toEqual([]);
    expect(style.transform).toBeUndefined();
  });

  test('is none over what scrolls to the side itself, nor with a selection', () => {
    const { down, move, up, text, posted, selection, document } = page();
    const swipe = target => {
      down([[300, 400]], { target });
      move([[200, 400]]);
      up();
      return posted.splice(0).length > 0;
    };
    expect(swipe(el('CODE', el('PRE', text, { wide: true, overflow: 'auto hidden' })))).toBe(false);
    expect(swipe(el('INPUT', text))).toBe(false);
    // It is cut off, not scrolled; and what could scroll has no reason to.
    expect(swipe(el('SPAN', el('DIV', text, { wide: true, overflow: 'hidden auto' })))).toBe(true);
    expect(swipe(el('SPAN', el('DIV', text, { more: 900, overflow: 'auto' })))).toBe(true);
    selection.isCollapsed = false;
    expect(swipe(text)).toBe(false);
    selection.isCollapsed = true;
    document.documentElement.scrollWidth = 700;
    expect(swipe(text)).toBe(false);
  });

  test('ends without a chapter when a second finger comes, or the system takes the finger', () => {
    const { down, move, up, send, posted, style } = page();
    down([[300, 400]]);
    move([[150, 400]]);
    down([[200, 600]], { others: [[150, 400]] });
    expect(posted.pop()).toEqual({ type: 'swipeEnd', next: true, distance: 0 });
    up([[150, 400]]);
    up();
    down([[300, 400]]);
    move([[150, 400]]);
    send('touchcancel', { touches: [] });
    expect(posted.pop()).toEqual({ type: 'swipeEnd', next: true, distance: 0 });
    expect(style.transform).toBe('');
    expect(posted.map(({ type }) => type)).toEqual(['swipe', 'swipe']);
  });
});

describe('two fingers', () => {
  const pinches = posted => posted.map(({ type, scale }) => [type, scale && Math.round(scale * 100) / 100]);

  test('change the size, counted from where they have clearly moved apart', () => {
    const { down, wait, move, up, posted } = page({ scrollY: 1000 });
    down([[150, 400]]);
    wait(30);
    down([[250, 400]], { others: [[150, 400]] });
    expect(move([[145, 400], [255, 400]])).toBe(true); // the page does not scroll meanwhile
    expect(posted).toEqual([]);
    move([[140, 400], [260, 400]]);
    move([[90, 400], [310, 400]]);
    move([[120, 400], [280, 400]]);
    up([[120, 400]]);
    move([[60, 400]]);
    up();
    expect(pinches(posted)).toEqual([['pinch', 1], ['pinch', 1.5], ['pinch', 1.2], ['pinchEnd', 1.2]]);
  });

  test('that come down in the same moment do so too, and make the text smaller', () => {
    const { down, move, up, posted } = page();
    down([[80, 280], [320, 460]]); // 300 apart
    move([[100, 295], [300, 445]]);
    move([[140, 325], [260, 415]]);
    up();
    expect(pinches(posted)).toEqual([['pinch', 1], ['pinch', 0.5], ['pinchEnd', 0.5]]);
  });

  test('that come down on two pieces of the text, which iOS tells in two events, do so too', () => {
    const { send, move, up, posted, text } = page();
    const touches = [[150, 400], [250, 600]].map(([x, y]) => ({ clientX: x, clientY: y }));
    for (let round = 0; round < 2; round++) {
      touches.forEach(touch => send('touchstart', { target: el('P', text), touches, changedTouches: [touch] }));
      move([[130, 360], [270, 640]]);
      move([[90, 280], [310, 720]]);
      up([[90, 280]]);
      up();
      expect(pinches(posted.splice(0)).map(([type]) => type)).toEqual(['pinch', 'pinch', 'pinchEnd']);
    }
  });

  test('that move together change nothing', () => {
    const { down, move, up, posted } = page();
    down([[150, 400], [250, 400]]);
    move([[150, 300], [252, 300]]);
    move([[150, 200], [255, 200]]);
    up();
    expect(posted).toEqual([]);
  });

  test('a third one calls the change off, and so does the system', () => {
    const { down, move, up, send, posted } = page();
    down([[150, 400], [250, 400]]);
    move([[100, 400], [300, 400]]);
    down([[200, 600]], { others: [[100, 400], [300, 400]] });
    expect(posted.pop()).toEqual({ type: 'pinchEnd', scale: null });
    move([[50, 400], [350, 400], [200, 600]]);
    up();
    down([[150, 400], [250, 400]]);
    move([[100, 400], [300, 400]]);
    send('touchcancel', { touches: [] });
    expect(posted.pop()).toEqual({ type: 'pinchEnd', scale: null });
    expect(posted).toHaveLength(2);
  });

  test('do nothing when the second comes late, after the first has moved, or beside a thumb at the edge', () => {
    const { down, wait, move, up, posted } = page({ scrollY: 1000 });
    const spread = () => {
      expect(move([[60, 400], [300, 400]])).toBe(false);
      up();
    };
    down([[150, 400]]);
    wait(500);
    down([[250, 400]], { others: [[150, 400]] });
    spread();
    down([[150, 400]]);
    move([[150, 430]]);
    down([[250, 400]], { others: [[150, 430]] });
    spread();
    down([[20, 400], [250, 400]]);
    spread();
    expect(posted).toEqual([]);
  });

  test('do nothing where the app does not want it', () => {
    const { down, move, up, posted } = page({ gestures: { previous: true, next: true, pinch: false } });
    down([[150, 400], [250, 400]]);
    expect(move([[60, 400], [300, 400]])).toBe(false);
    up();
    expect(posted).toEqual([]);
  });
});

test('the app can say later which gestures there are', () => {
  const { window, down, move, posted } = page();
  new Function('window', gestureOptionsJs({ previous: false, next: false, pinch: false }))(window);
  down([[300, 400]]);
  move([[200, 400]]);
  expect(posted).toEqual([]);
});

test('a finger on the page ends the search for the kept place', () => {
  const { down, took } = page();
  expect(took.over).not.toHaveBeenCalled();
  down([[200, 300]]);
  expect(took.over).toHaveBeenCalledTimes(1);
});

test('a finger that was there before the script does no harm', () => {
  const { move, down, up, posted } = page();
  expect(move([[200, 300]])).toBe(false);
  down([[100, 300]], { others: [[200, 300]] });
  up();
  expect(posted).toEqual([]);
});

test('only the move of a finger can be held back from the page', () => {
  const { listeners } = page();
  expect(listeners.touchstart.map(({ options }) => options)).toEqual([{ passive: true }]);
  expect(listeners.touchmove.map(({ options }) => options)).toEqual([{ passive: false }]);
});

describe('what comes of a tap', () => {
  const tap = { zone: 'middle', atStart: false, atEnd: false, rested: true };
  const reading = { sides: true, hasNext: true };

  test.each([
    ['the middle shows the bars', {}, {}, 'bars'],
    ['the right side goes on', { zone: 'right' }, {}, 'on'],
    ['the left side goes back', { zone: 'left' }, {}, 'back'],
    ['on the first screen the left side shows the bars', { zone: 'left', atStart: true }, {}, 'bars'],
    ['on the last screen the right side goes to the next chapter', { zone: 'right', atEnd: true }, {}, 'next'],
    ['but not when the page has only just come there', { zone: 'right', atEnd: true, rested: false }, {}, null],
    ['and without a next chapter it shows the bars', { zone: 'right', atEnd: true }, { hasNext: false }, 'bars'],
    ['but not under a finger that taps quickly to the end', { zone: 'right', atEnd: true, rested: false }, { hasNext: false }, null],
    ['nor to the start, where the next tap would be one on them', { zone: 'left', atStart: true, rested: false }, {}, null],
    ['one in the middle need not wait', { rested: false }, {}, 'bars'],
    ['the sides show the bars when they are switched off, or when the bars stand there', { zone: 'right' }, { sides: false }, 'bars'],
    ['something unknown shows the bars', { zone: undefined }, {}, 'bars'],
  ])('%s', (_, given, options, expected) => {
    expect(tapAction({ ...tap, ...given }, { ...reading, ...options })).toBe(expected);
  });
});
