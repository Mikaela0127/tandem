/* eslint-disable no-new-func -- the script is a source string; the tests load it as the web view would */
import fs from 'fs';
import path from 'path';

// The part of the page's script that hears taps and pulls, as the reader's file has it now.
const reader = fs.readFileSync(path.join(__dirname, '../main/screens/chapterReader.jsx'), 'utf8');
const from = reader.indexOf('    // Handle tap events and send to RN');
const to = reader.indexOf('    // Indicate that initial JavaScript');
const script = new Function('PULL_THRESHOLD', `return \`${reader.slice(from, to)}\``)(150);

// A piece of the page inside another one; closest() knows names of tags only.
function el(tagName, parent = null) {
  const node = {
    tagName,
    closest: selector => (tagName === selector.toUpperCase() ? node : parent?.closest(selector) ?? null),
  };
  return node;
}

// Runs the script on a page that is `height` high in a window of 800, scrolled to `scrollY`.
function page({ height = 3000, scrollY = 0 } = {}) {
  const posted = [];
  const listeners = {};
  const tookOver = jest.fn();
  const window = {
    scrollY,
    innerHeight: 800,
    ReactNativeWebView: { postMessage: message => posted.push(JSON.parse(message)) },
  };
  const document = {
    body: { style: {}, scrollHeight: height },
    addEventListener: (name, listener, options) => {
      listeners[name] = { listener, options };
    },
  };
  new Function('window', 'document', 'tdmUserTookOver', script)(window, document, tookOver);
  // Hands the script an event and returns whether the page's own answer to it was held back.
  const send = (name, event) => {
    const preventDefault = jest.fn();
    listeners[name].listener({ ...event, preventDefault });
    return preventDefault.mock.calls.length > 0;
  };
  return {
    posted,
    window,
    listeners,
    tookOver,
    style: document.body.style,
    click: target => send('click', { target }),
    down: y => send('touchstart', { touches: [{ clientX: 200, clientY: y }] }),
    move: y => send('touchmove', { touches: [{ clientX: 200, clientY: y }] }),
    up: () => send('touchend', { touches: [] }),
  };
}

const atTheEnd = { height: 3000, scrollY: 2200 };

describe('a tap', () => {
  test('on the text opens or closes the bars', () => {
    const { click, posted } = page();
    expect(click(el('P'))).toBe(true);
    expect(click(el('EM', el('P')))).toBe(true);
    expect(posted).toEqual([{ type: 'tap' }, { type: 'tap' }]);
  });

  test.each([['A'], ['BUTTON'], ['INPUT']])('on <%s> is left to the page', tag => {
    const { click, posted } = page();
    expect(click(el(tag, el('P')))).toBe(false);
    expect(posted).toEqual([]);
  });

  test('on the line that opens the details is left to the page, whatever part of it was hit', () => {
    const { click, posted } = page();
    expect(click(el('SUMMARY', el('DETAILS')))).toBe(false);
    expect(click(el('B', el('SUMMARY', el('DETAILS'))))).toBe(false);
    expect(posted).toEqual([]);
  });

  test('on the opened details counts as one on the text', () => {
    const { click, posted } = page();
    expect(click(el('P', el('DETAILS')))).toBe(true);
    expect(posted).toEqual([{ type: 'tap' }]);
  });
});

describe('pulling further at the end of the chapter', () => {
  test('moves the page with the finger and tells how far; letting go puts it back', () => {
    const { down, move, up, posted, style } = page(atTheEnd);
    down(600);
    expect(style.transition).toBe('none');
    expect(move(500)).toBe(true);
    expect(style.transform).toBe('translateY(-40px)');
    move(400);
    expect(style.transform).toBe('translateY(-80px)');
    up();
    expect(style.transform).toBe('translateY(0px)');
    expect(style.transition).toBe('transform 0.25s ease-out');
    expect(posted).toEqual([
      { type: 'pull', distance: 100 },
      { type: 'pull', distance: 200 },
      { type: 'pullEnd', distance: 200 },
    ]);
  });

  test('five pixels before the end is the end', () => {
    const { down, move, posted } = page({ height: 3000, scrollY: 2195 });
    down(600);
    expect(move(590)).toBe(true);
    expect(posted).toEqual([{ type: 'pull', distance: 10 }]);
  });

  test('a chapter shorter than the window is always at its end', () => {
    const { down, move, posted } = page({ height: 500 });
    down(600);
    expect(move(500)).toBe(true);
    expect(posted).toEqual([{ type: 'pull', distance: 100 }]);
  });

  test('before the end the page scrolls and nothing is told', () => {
    const { down, move, up, posted, style } = page({ height: 3000, scrollY: 2100 });
    down(600);
    expect(move(400)).toBe(false);
    up();
    expect(style.transform).toBeUndefined();
    expect(posted).toEqual([]);
  });

  test('a finger that moves down at the end scrolls back', () => {
    const { down, move, up, posted } = page(atTheEnd);
    down(400);
    expect(move(500)).toBe(false);
    up();
    expect(posted).toEqual([]);
  });

  test('one pull is not counted into the next one', () => {
    const { down, move, up, posted } = page(atTheEnd);
    down(600);
    move(400);
    up();
    posted.length = 0;
    down(600);
    up();
    expect(posted).toEqual([]);
  });
});

test('a finger on the page ends the search for the kept place', () => {
  const { down, tookOver } = page();
  expect(tookOver).not.toHaveBeenCalled();
  down(300);
  expect(tookOver).toHaveBeenCalledTimes(1);
});

test('only the move of a finger can be held back from the page', () => {
  const { listeners } = page();
  expect(listeners.touchstart.options).toEqual({ passive: true });
  expect(listeners.touchmove.options).toEqual({ passive: false });
});
