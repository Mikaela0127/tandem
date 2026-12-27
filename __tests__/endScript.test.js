/* eslint-disable no-new-func -- the scripts are source strings; the tests load them as the web view would */
// The two buttons at the end of a chapter, on a page with the script that hears the fingers.
import { END, endScript, endStateJs } from '../main/reader/endScript';
import { gestureScript } from '../main/reader/gestureScript';
import { pageVariables } from '../main/reader/pageTheme';
import { PAGE_ROOM } from '../main/reader/typeCss';
import { themes } from '../main/utils/themes';

jest.mock('react-native', () => ({ Platform: { OS: 'android' }, Dimensions: { get: () => ({ width: 360, height: 800 }) } }));
jest.useFakeTimers();

const [WIDTH, HEIGHT] = [400, 800];
const [KUDOS, SHARE] = [0, 1];
const LOOK = {
  lang: 'en',
  fontSize: 16,
  iconSize: 18,
  names: { kudos: 'Kudos', sending: 'Sending...', given: 'Kudos given', share: 'Share' },
  kudos: 'kudos',
};

// The page of a chapter, scrolled to its end, as far as the scripts look at it. `shadow`: whether the
// web view knows shadow roots; `next`: whether a pull opens another chapter.
function page({ work = true, shadow = true, next = true } = {}) {
  const posted = [];
  const listeners = {};
  const listen = (name, listener) => { (listeners[name] ??= []).push(listener); };
  const element = tagName => {
    const node = {
      tagName,
      attributes: {},
      children: [],
      parentElement: null,
      heard: [],
      textContent: '',
      style: { setProperty: () => {} },
      setAttribute: (name, value) => { node.attributes[name] = String(value); },
      appendChild: child => {
        node.children.push(child);
        child.parentElement = node;
        return child;
      },
      addEventListener: (_click, listener) => node.heard.push(listener),
      getBoundingClientRect: () => ({ left: 100, width: 80, bottom: 700, height: 44 }),
      closest: list => {
        const found = list.split(', ').some(one =>
          one[0] === '[' ? one.slice(1, -1) in node.attributes : one.replace(/\[.*/, '') === tagName);
        return found ? node : node.parentElement?.closest(list) ?? null;
      },
    };
    if (shadow) node.attachShadow = ({ mode }) => (node.shadow = Object.assign(element('#shadow-root'), { mode, host: node }));
    return node;
  };
  const body = Object.assign(element('body'), { scrollHeight: 3000 });
  const skin = body.appendChild(element('div'));
  const window = {
    scrollY: 2200,
    innerWidth: WIDTH,
    innerHeight: HEIGHT,
    tdmGestures: { previous: true, next, pinch: true },
    ReactNativeWebView: { postMessage: message => posted.push(JSON.parse(message)) },
    addEventListener: listen,
    getSelection: () => ({ isCollapsed: true }),
    getComputedStyle: () => ({ overflowX: 'visible', overflowY: 'visible' }),
  };
  const document = {
    body,
    documentElement: { scrollWidth: WIDTH, style: {} },
    addEventListener: listen,
    createElement: element,
    createElementNS: (_space, name) => element(name),
    getElementById: id => (work && id === 'workskin' ? skin : null),
  };
  new Function(
    'window', 'document', 'TDM_CHAPTER_KEY', 'tdmUserTookOver', 'tdmReaderScrolls', 'tdmMaxScroll', 'tdmAppScrolls', 'tdmTarget', 'tdmTr',
    `${gestureScript}${endScript}`,
  )(window, document, '7:1', () => {}, () => {}, () => 2200, null, null, { suppressClick: false });

  const host = body.children[1];
  const all = node => [node, ...node.children.flatMap(all), ...(node.shadow ? all(node.shadow) : [])];
  const button = i => all(host).filter(({ tagName }) => tagName === 'button')[i];
  const part = (i, name) => all(button(i)).find(({ attributes }) => attributes.class === name);
  // What the document is told of something in a shadow root is told of its host.
  const seen = node => {
    for (let one = node; one; one = one.parentElement) if (one.host) return one.host;
    return node;
  };
  const send = (name, event) => listeners[name].forEach(listener => listener({ preventDefault: () => {}, ...event }));
  const at = (x, y) => [{ clientX: x, clientY: y }];
  const reader = {
    body, skin, host, posted, button,
    row: () => button(KUDOS).parentElement,
    css: () => all(host).find(({ tagName }) => tagName === 'style').textContent,
    name: i => part(i, 'tdm-end-name').textContent,
    // The names that a button keeps room for.
    room: i => part(i, 'tdm-end-widest').textContent.split('\n'),
    icon: i => all(button(i)).find(({ tagName }) => tagName === 'path').attributes.d,
    show: look => new Function('window', endStateJs({ ...LOOK, ...look }))(window),
    scrolled: () => send('scroll'),
    mouse: () => send('mousedown', { target: host }),
    down: (target = button(KUDOS)) => send('touchstart', { target: seen(target), touches: at(140, 680), changedTouches: at(140, 680) }),
    move: (x, y) => send('touchmove', { touches: at(x, y), cancelable: true }),
    up: () => send('touchend', { touches: [] }),
    click: (target = button(KUDOS)) => {
      target.heard.forEach(listener => listener({ target }));
      send('click', { target: seen(target), clientX: 140, clientY: 680 });
    },
    tap: target => {
      reader.down(target);
      jest.advanceTimersByTime(60);
      reader.up();
      reader.click(target);
    },
    rest: () => jest.advanceTimersByTime(1000),
  };
  if (host) reader.show();
  reader.rest();
  return reader;
}

describe('the buttons at the end of a chapter', () => {
  test('stand after the work, over the room there, and add nothing to the height of the page', () => {
    const { body, skin, host } = page();
    expect(body.children.map(node => node === skin)).toEqual([true, false]);
    const rules = host.attributes.style.split(';').filter(Boolean).map(rule => rule.split(':').map(part => part.trim()));
    // Whatever CSS the page has besides.
    expect(Object.fromEntries(rules)).toMatchObject({
      all: 'initial !important',
      display: 'block !important',
      height: '0 !important',
      position: 'relative !important',
    });
    // In large text they can stand one below the other.
    expect(END.gap + 2 * (END.height + END.space)).toBeLessThanOrEqual(PAGE_ROOM);
    expect(END.height).toBeGreaterThanOrEqual(44);
  });

  test('are not on a page without a chapter, which says why there is none', () => {
    const { host, show } = page({ work: false });
    expect(host).toBeUndefined();
    expect(() => show()).not.toThrow();
  });

  test('are out of reach for whatever is in the page', () => {
    const { host } = page();
    expect(host.children).toEqual([]);
    expect(host.shadow.mode).toBe('closed');
  });

  test('show what the app says, and keep their width', () => {
    const { button, icon, name, room, row, show } = page();
    const labels = () => [KUDOS, SHARE].map(i => [name(i), button(i).attributes['aria-label'], button(i).attributes['aria-busy']]);
    expect(labels()).toEqual([['Kudos', 'Kudos', 'false'], ['Share', 'Share', 'false']]);
    expect(row().style.fontSize).toBe('16px');
    const outline = icon(KUDOS);

    show({ kudos: 'sending' });
    expect(labels()).toEqual([['Sending...', 'Sending...', 'true'], ['Share', 'Share', 'false']]);
    expect(icon(KUDOS)).toBe(outline);

    show({ kudos: 'given', lang: 'zh-Hant', fontSize: 20 });
    expect(labels()).toEqual([['Kudos given', 'Kudos given', 'false'], ['Share', 'Share', 'false']]);
    expect(icon(KUDOS)).not.toBe(outline);
    expect(row().attributes.lang).toBe('zh-Hant');
    expect(row().style.fontSize).toBe('20px');
    // Else the other one would move, just where a finger may be.
    expect(room(KUDOS)).toEqual(['Kudos', 'Sending...', 'Kudos given']);
  });
});

// As the text has them: on every paper, and in place when another one is chosen on the open page.
test('their colours are those that the page is given', () => {
  const { css } = page();
  const given = Object.keys(pageVariables(themes.light));
  const used = [...css().matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name).filter(name => !name.startsWith('--tdm-'));
  expect(given).toEqual(expect.arrayContaining(used));
  expect(used).toContain('--liked-color');
  expect(css()).not.toMatch(/#[0-9a-f]{3,8}\b|rgb/i);
});

describe.each([['in a shadow root', true], ['in the page itself, before there were any', false]])('a tap, with the buttons %s', (_where, shadow) => {
  const PLACE = { left: 0.25, width: 0.2, bottom: 100, height: 44 };

  test('on one of them is told with its place, and is none on the page', () => {
    const { button, posted, rest, tap } = page({ shadow });
    tap(button(KUDOS));
    rest();
    tap(button(SHARE));
    expect(posted).toEqual([
      { type: 'end', key: '7:1', action: 'kudos', place: PLACE },
      { type: 'end', key: '7:1', action: 'share', place: PLACE },
    ]);
  });

  test('between them is nothing, and one on the text is for the page as before', () => {
    const { posted, row, skin, tap } = page({ shadow });
    tap(row());
    expect(posted).toEqual([]);
    tap(skin);
    expect(posted).toEqual([expect.objectContaining({ type: 'tap' })]);
  });
});

// Kudos cannot be taken back.
describe('kudos are not given by', () => {
  const told = ({ posted }) => posted.filter(({ type }) => type === 'end').map(({ action }) => action);

  test('one of several quick taps at the side, under which the end of the chapter has come', () => {
    const reader = page();
    reader.scrolled();
    jest.advanceTimersByTime(200);
    reader.tap();
    expect(told(reader)).toEqual([]);
    reader.rest();
    reader.tap(reader.skin);
    jest.advanceTimersByTime(200);
    reader.tap();
    expect(told(reader)).toEqual([]);
    reader.rest();
    reader.tap();
    expect(told(reader)).toEqual(['kudos']);
  });

  test.each([['a pull', 140, 640], ['a swipe', 100, 680], ['a short one back into the text', 140, 692]])('%s that begins on the button', (_name, x, y) => {
    const reader = page();
    reader.down();
    reader.move(x, y);
    reader.up();
    reader.click();
    expect(told(reader)).toEqual([]);
  });

  test('a finger that stops the page there', () => {
    const reader = page();
    reader.down(reader.skin);
    reader.scrolled();
    reader.up();
    reader.down();
    jest.advanceTimersByTime(600);
    reader.up();
    reader.click();
    expect(told(reader)).toEqual([]);
  });

  test('but by a mouse, by a key and by a screen reader, which have no finger', () => {
    const reader = page();
    reader.click();
    reader.mouse();
    reader.click();
    expect(told(reader)).toEqual(['kudos', 'kudos']);
  });
});

describe('a pull to the next chapter', () => {
  const opacity = ({ row }) => row().style.opacity;

  test('makes them give way to its ring, and they come back', () => {
    const reader = page();
    reader.down(reader.skin);
    reader.move(140, 670);
    expect(opacity(reader)).toBeCloseTo(1 - 10 / 75);
    reader.move(140, 580);
    expect(opacity(reader)).toBe(0);
    reader.up();
    expect(opacity(reader)).toBe('');
  });

  test('has no ring in the last chapter, and they stay', () => {
    const reader = page({ next: false });
    reader.down(reader.skin);
    reader.move(140, 580);
    expect(opacity(reader)).toBe('');
  });
});
