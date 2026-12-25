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
