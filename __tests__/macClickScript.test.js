import { macClickScript } from '../main/reader/macClickScript';

// Runs the script and hands it what WebKit gives a page on a Mac. Returns the clicks that the
// page's own scripts, which listen after it, still see.
function clicksSeen(events) {
  const listeners = {};
  const document = {
    addEventListener: (name, listener, capture) => {
      // Only then is it asked before the page's listeners, on whatever the click is.
      expect(capture).toBe(true);
      listeners[name] = listener;
    },
  };
  // eslint-disable-next-line no-new-func
  new Function('document', macClickScript)(document);
  const seen = [];
  events.forEach(([name, x, y]) => {
    let stopped = false;
    let followed = true;
    listeners[name]?.({
      clientX: x,
      clientY: y,
      stopImmediatePropagation: () => {
        stopped = true;
      },
      preventDefault: () => {
        followed = false;
      },
    });
    if (name !== 'click') return;
    // A click that the page does not hear of must not open the link under it either.
    expect(followed).toBe(!stopped);
    if (!stopped) seen.push([x, y]);
  });
  return seen;
}

const placeless = [['mousedown', -1, -1], ['mouseup', -1, -1], ['click', -1, -1]];
const click = [['mousedown', 120, 500], ['mouseup', 120, 500], ['click', 120, 500]];

test('a click of the mouse counts', () => {
  expect(clicksSeen([...click, ...click])).toEqual([[120, 500], [120, 500]]);
});

test('of a click that comes twice, only the one with a place counts', () => {
  expect(clicksSeen([...placeless, ...click])).toEqual([[120, 500]]);
  expect(clicksSeen([...click, ...placeless])).toEqual([[120, 500]]);
});

test('the next click counts again', () => {
  expect(clicksSeen([...placeless, ...click, ...click])).toEqual([[120, 500], [120, 500]]);
  // The button came up outside the page, so no click followed the first press.
  expect(clicksSeen([['mousedown', -1, -1], ...click])).toEqual([[120, 500]]);
});

test('a click that no press of the mouse came before is left alone', () => {
  // A screen reader's, or a key's.
  expect(clicksSeen([['click', 0, 0]])).toEqual([[0, 0]]);
});

describe('the second button', () => {
  // What Tandem opens for it, and whether the system's own menu stays away.
  const press = ({ link = false, selected = '', seg = '7', inited = true, selectable = false } = {}) => {
    let listener;
    const document = { body: {}, addEventListener: (name, added) => name === 'contextmenu' && (listener = added) };
    const post = jest.fn();
    // eslint-disable-next-line no-new-func
    new Function('document', 'window', 'getComputedStyle', 'tdmTr', 'tdmTrPost', macClickScript)(
      document,
      { getSelection: () => ({ toString: () => selected }) },
      () => ({ webkitUserSelect: selectable ? 'text' : 'none' }),
      { inited },
      post,
    );
    const found = { 'a[href]': link ? {} : null, '[data-seg]': seg === null ? null : { getAttribute: () => seg } };
    const preventDefault = jest.fn();
    listener({ target: { closest: selector => found[selector] }, preventDefault });
    return { opens: post.mock.calls.map(([message]) => message), only: preventDefault.mock.calls.length === 1 };
  };

  test('opens the menu of the paragraph, as holding it does on a touch screen', () => {
    expect(press()).toEqual({ opens: [{ type: 'tr:longpress', seg: 7 }], only: true });
    expect(press({ selectable: true })).toEqual({ opens: [{ type: 'tr:longpress', seg: 7 }], only: true });
  });

  test.each([
    ['a link', { link: true }],
    ['selected text', { selected: 'some words', selectable: true }],
    ['text that can be selected', { inited: false, selectable: true }],
  ])('%s has the menu of the system', (_name, where) => {
    expect(press(where)).toEqual({ opens: [], only: false });
  });

  test.each([
    ['the margin', { seg: null }],
    ['a page without translation', { inited: false }],
  ])('%s has no menu', (_name, where) => {
    expect(press(where)).toEqual({ opens: [], only: true });
  });
});
