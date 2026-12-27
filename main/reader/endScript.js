// Two buttons at the end of a chapter, under the text and AO3's notes: kudos for the work, and sharing
// it. The page shows them and tells of a tap; the app does the rest (useChapterEnd.jsx).
//
// - They lie over the room that is free under the text anyway (PAGE_ROOM of typeCss.js), in a box
//   without height: the page is as high as without them. The place in the text, what counts as read,
//   the pull and the slider all go by that height.
// - They are no text of the work. They stand outside #workskin, where neither its CSS comes nor what
//   looks for paragraphs; and in a shadow root, for the CSS that a chapter can have for the whole page.
//   Before Chromium 53 there is none, and they stand in the page itself.
// - [data-tdm-action] makes them a control for the scripts that hear taps, with the gap between them.
//
// It stands after gestureScript.js, and uses its tdmTell, tdmPressed and what it knows of the fingers.
import { PULL_THRESHOLD } from './gestureScript';

// In pixels: how far under the text they begin, how high each is, and what is free under it. Large text
// can need two rows of them, which still fit in PAGE_ROOM. Close to the text, since the reader's bar
// covers all but 36 pixels under it.
export const END = { gap: 4, height: 44, space: 8 };

// favorite-border, favorite and share of the app's icon font.
const HEART =
  'M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 ' +
  '21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 ' +
  '8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 ' +
  '5.74-7.9 10.05z';
const FULL_HEART =
  'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 ' +
  '16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';
const ARROWS =
  'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 ' +
  '2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 ' +
  '1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 ' +
  '2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z';

// Over whatever of the work hangs out under the text, as the rest of a floating picture does. To stand
// below that would make the page higher.
const HOST = [
  'all: initial',
  'display: block',
  'position: relative',
  'z-index: 2147483647',
  'height: 0',
  'direction: ltr',
  '-webkit-user-select: none',
  'user-select: none',
]
  .map(rule => `${rule} !important;`)
  .join('');

// Like the app's own buttons, in the colours of the text. In an old web view a <button> is no flex box,
// hence the one in it, and there is no gap in one. A button is as wide as its longest name at least:
// else both would move when kudos are given, or go into two rows.
const CSS = `
.tdm-end {
  position: absolute; top: ${END.gap}px; left: -6px; right: -6px; max-width: 372px; margin: 0 auto;
  display: flex; flex-wrap: wrap;
  font: 600 16px/1.2 -apple-system, sans-serif; color: var(--text-color);
  -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent;
}
.tdm-end button {
  -webkit-appearance: none; appearance: none; box-sizing: border-box; overflow: visible;
  flex: 1 1 0px; max-width: calc(100% - 12px); height: ${END.height}px; margin: 0 6px ${END.space}px; padding: 0 10px;
  font: inherit; color: inherit;
  background: var(--input-bg-color); border: 1px solid var(--border-color); border-radius: 11px;
}
.tdm-end button:active, .tdm-end button[aria-busy="true"] { opacity: 0.5; }
.tdm-end button:focus { outline: 2px solid var(--primary-color); outline-offset: 2px; }
.tdm-end button:focus:not(:focus-visible) { outline: none; }
.tdm-end-face { display: flex; align-items: center; justify-content: center; }
.tdm-end svg { flex: none; width: var(--tdm-icon); height: var(--tdm-icon); margin-right: 8px; fill: var(--icon-color); }
.tdm-end .tdm-end-given svg { fill: var(--liked-color); }
.tdm-end-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tdm-end-widest {
  display: block; height: 0; overflow: hidden; visibility: hidden; white-space: pre;
  padding-left: calc(var(--tdm-icon) + 8px);
}
`;

export const endScript = `
    (function () {
      // The page that says why there is no chapter has no work in it.
      if (!document.getElementById('workskin')) return;
      const make = function (parent, name, className) {
        const drawn = name === 'svg' || name === 'path';
        const el = drawn ? document.createElementNS('http://www.w3.org/2000/svg', name) : document.createElement(name);
        if (className) el.setAttribute('class', className);
        parent.appendChild(el);
        return el;
      };
      const host = make(document.body, 'div');
      host.setAttribute('data-tdm-action', 'end');
      host.setAttribute('style', '${HOST}');
      const root = host.attachShadow ? host.attachShadow({ mode: 'closed' }) : host;
      make(root, 'style').textContent = ${JSON.stringify(CSS)};
      const row = make(root, 'div', 'tdm-end');

      // Whether whoever taps means the button: kudos cannot be taken back. One of several quick taps at
      // the side does not, under which the end of the chapter has come; nor does a finger that has
      // moved, or has stopped the page.
      const meant = function () {
        const pressed = tdmPressed();
        if (!pressed) return true; // a key, or a screen reader
        if (pressed.stopped || (pressed.target && tdmGesture !== null)) return false;
        return Date.now() - Math.max(tdmScrolledAt, tdmTappedAt) >= 400;
      };

      // A button, and how to give it another look.
      const makeButton = function (action) {
        const button = make(row, 'button');
        button.setAttribute('type', 'button');
        const face = make(button, 'span', 'tdm-end-face');
        const icon = make(face, 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        const path = make(icon, 'path');
        const name = make(face, 'span', 'tdm-end-name');
        const widest = make(button, 'span', 'tdm-end-widest');
        button.addEventListener('click', function () {
          if (!meant()) return;
          const box = button.getBoundingClientRect();
          tdmTell({
            type: 'end',
            key: TDM_CHAPTER_KEY,
            action: action,
            place: {
              left: box.left / window.innerWidth,
              width: box.width / window.innerWidth,
              bottom: window.innerHeight - box.bottom,
              height: box.height,
            },
          });
        });
        return function (look) {
          button.setAttribute('class', look.given ? 'tdm-end-given' : '');
          button.setAttribute('aria-label', look.name);
          button.setAttribute('aria-busy', !!look.busy);
          button.setAttribute('aria-disabled', !!look.busy);
          path.setAttribute('d', look.icon);
          name.textContent = look.name;
          widest.textContent = look.names.join('\\n');
        };
      };
      const setKudos = makeButton('kudos');
      const setShare = makeButton('share');
      window.tdmSetEnd = function (end) {
        // For the shapes of Chinese characters. The rules of the host would take that away from it.
        row.setAttribute('lang', end.lang);
        row.style.fontSize = end.fontSize + 'px';
        row.style.setProperty('--tdm-icon', end.iconSize + 'px');
        setKudos(end.kudos);
        setShare(end.share);
      };

      // The ring of a pull to the next chapter comes up where they stand (GestureIndicator.jsx).
      const giveWay = function () {
        const pulled = tdmGesture === 'pull' && window.tdmGestures.next;
        row.style.opacity = pulled ? Math.max(0, 1 - tdmDistance / ${PULL_THRESHOLD / 2}) : '';
      };
      ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (name) {
        document.addEventListener(name, giveWay, { passive: true });
      });
    })();
`;

/**
 * Tells the page what the buttons show. `kudos` is one of 'kudos', 'sending' and 'given', which `names`
 * has a name for, as for 'share'. The sizes are in pixels.
 */
export const endStateJs = ({ lang, fontSize, iconSize, names, kudos }) => {
  const end = {
    lang,
    fontSize,
    iconSize,
    kudos: {
      name: names[kudos],
      names: [names.kudos, names.sending, names.given],
      icon: kudos === 'given' ? FULL_HEART : HEART,
      given: kudos === 'given',
      busy: kudos === 'sending',
    },
    share: { name: names.share, names: [names.share], icon: ARROWS },
  };
  return `window.tdmSetEnd && window.tdmSetEnd(${JSON.stringify(end)}); true;`;
};
