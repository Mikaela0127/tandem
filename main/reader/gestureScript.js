// The part of the page's script that hears the reader's fingers: a tap, a swipe to another chapter,
// the pull past the end of the chapter, and two fingers for the size of the text. The page tells
// what it saw, and the app decides what comes of it (tapAction below, and ChapterReader).
//
// - What a touch is gets decided once, after its first eight pixels. Else the pull would begin with
//   the first pixel upwards, and swallow the swipe just at the end of a chapter, where it is made
//   most; and a pinch there would open the next chapter. Not later: Android tells of a finger only
//   after about as many pixels, and a move that is let through then belongs to the web view.
// - The page's own scrolling comes first: a touch that has begun to scroll stays one.
//
// It uses tdmUserTookOver, tdmReaderScrolls and tdmMaxScroll of positionScript.js, and tdmTr of
// translationScript.js.

// How far, in pixels, the finger has to pull for the next chapter, and to swipe for another one.
export const PULL_THRESHOLD = 150;
export const SWIPE_THRESHOLD = 96;

// A side of the page: this part of its width, and no more than so many pixels.
const SIDE = 0.3;
const SIDE_MAX = 220;

export const gestureScript = `
    // What answers to a tap by itself.
    const TDM_CONTROLS = 'a[href], button, input, select, textarea, label, summary, audio, video, [data-tdm-action]';

    function tdmTell(message) {
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
    }

    // --- Scrolling: by the app, and by a finger ---

    let tdmScrolledAt = Date.now();
    let tdmFlungAt = 0; // the last scroll by a finger, or by what the finger has left moving
    let tdmFingerDown = false;
    window.addEventListener('scroll', function () {
      const now = Date.now();
      if (tdmTarget === null) {
        if (tdmFingerDown || now - tdmFlungAt < 150) tdmFlungAt = now;
      } else if (Math.abs(window.scrollY - tdmTarget) < 2) {
        tdmTarget = null;
      }
      tdmScrolledAt = now;
    }, { passive: true });
    tdmAppScrolls = function () { return tdmTarget !== null && Date.now() - tdmScrolledAt < 600; };

    // By parts of the window, or to one end of the chapter. What comes while the page is still on
    // its way is added to where it goes: of quick taps and keys every one counts.
    function tdmScrollBy(payload) {
      const from = tdmAppScrolls() ? tdmTarget : window.scrollY;
      const last = Math.max(0, document.body.scrollHeight - window.innerHeight);
      const to = payload.end === 'top' ? 0 : payload.end === 'bottom' ? last : from + payload.pages * window.innerHeight;
      const top = Math.min(last, Math.max(0, to));
      // Before Chromium 61 a page does not move smoothly, and scrollTo() takes nothing but two numbers.
      const smooth = 'scrollBehavior' in document.documentElement.style;
      const calm = payload.held || !smooth || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      tdmReaderScrolls();
      tdmTarget = calm || Math.abs(top - window.scrollY) < 2 ? null : top;
      tdmScrolledAt = Date.now();
      if (calm) window.scrollTo(0, top);
      else window.scrollTo({ top: top, behavior: 'smooth' });
    }

    // --- Taps ---

    function tdmTextSelected() {
      const selection = window.getSelection();
      return !!selection && !selection.isCollapsed;
    }

    // The first finger of the last touch: where and when it came down, and what was there.
    let tdmTouch = null;
    let tdmTappedAt = 0;

    // The touch, or the button of a mouse, that a click comes from.
    function tdmPressed() {
      return tdmTouch && Date.now() - tdmTouch.at < tdmTouch.lasted + 500 ? tdmTouch : null;
    }
    // By the time of the click, a selection that was there is gone already.
    document.addEventListener('mousedown', function () {
      if (!tdmPressed()) tdmTouch = { at: Date.now(), lasted: 0, selected: tdmTextSelected() };
    }, true);

    function tdmNamed(name) {
      return document.getElementById(name) || document.getElementsByName(name)[0];
    }
    // To a note, or from it back into the text. The address of such a link is one of AO3's own.
    function tdmGoWithin(link) {
      const name = link.getAttribute('href').slice(1);
      let place = tdmNamed(name);
      try {
        place = place || tdmNamed(decodeURIComponent(name));
      } catch (_) {
        // A percent sign that stands for itself.
      }
      if (!place) return;
      tdmReaderScrolls();
      // In the middle; what is too high for that begins just under the bar at the top.
      const high = place.getBoundingClientRect().height > window.innerHeight - 200;
      if (high) place.style.scrollMarginTop = '100px';
      place.scrollIntoView({ block: high ? 'start' : 'center' });
    }

    document.addEventListener('click', function (e) {
      const link = e.target.closest('a[href]');
      if (link) {
        e.preventDefault();
        // The page itself goes nowhere: while the app is busy Android would not wait for its
        // answer, and the page there would get the reader's scripts.
        if (link.getAttribute('href')[0] === '#') tdmGoWithin(link);
        else tdmTell({ type: 'link', url: link.href });
        return;
      }
      if (e.target.closest(TDM_CONTROLS)) return;
      e.preventDefault();
      const pressed = tdmPressed() || {};
      if (pressed.stopped || pressed.selected || tdmTextSelected()) return;
      const side = Math.min(window.innerWidth * ${SIDE}, ${SIDE_MAX});
      // A click that no finger made has no place, and a long one is no quick tap at a side.
      const middle = (e.clientX === 0 && e.clientY === 0) || pressed.lasted > 500;
      const now = Date.now();
      tdmTell({
        type: 'tap',
        zone: middle ? 'middle' : e.clientX < side ? 'left' : e.clientX > window.innerWidth - side ? 'right' : 'middle',
        atStart: window.scrollY < 5,
        atEnd: window.scrollY > tdmMaxScroll() - 5,
        rested: now - Math.max(tdmScrolledAt, tdmTappedAt) >= 400,
      });
      tdmTappedAt = now;
    });

    // --- Swipe, pull and pinch ---

    // Which of them there are at the moment: see gestureOptionsJs.
    window.tdmGestures = window.tdmGestures || {};
    // What the fingers do: null until that is decided, 'page' for what is left to the web view,
    // 'pull', 'swipe', 'pinch', and 'spread' for two fingers that may become a pinch.
    let tdmGesture = 'page';
    let tdmDistance = 0; // of a pull or swipe; between the two fingers, where the pinch began
    let tdmForward = false; // the swipe is one to the next chapter
    let tdmScale = 1;

    // Whether the finger is on something in the page that it scrolls: to the side, or on to its end.
    function tdmInBox(sideways) {
      for (let el = tdmTouch.target; el && el !== document.body; el = el.parentElement) {
        const more = sideways ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight - el.scrollTop;
        if (more > 1 && /auto|scroll/.test(window.getComputedStyle(el)[sideways ? 'overflowX' : 'overflowY'])) return true;
      }
      return false;
    }

    // Where the finger moves the thing under it to the side.
    function tdmMovesSideways() {
      return !!tdmTouch.target.closest('input, audio, video') ||
        document.documentElement.scrollWidth > window.innerWidth + 1 || tdmInBox(true);
    }

    // The outer edges belong to the system's way back, and to the hand that holds the device.
    function tdmAtEdge(finger) {
      return finger.clientX < 32 || finger.clientX > window.innerWidth - 32;
    }

    function tdmDecide(e, dx, dy) {
      // It has been held, and the menu of its paragraph is open.
      if (tdmTr.suppressClick) return 'page';
      const atBottom = window.scrollY + window.innerHeight >= document.body.scrollHeight - 5;
      if (atBottom && dy < 0 && -dy > Math.abs(dx)) return tdmInBox(false) ? 'page' : 'pull';
      const wanted = dx < 0 ? window.tdmGestures.next : window.tdmGestures.previous;
      if (!wanted || Math.abs(dx) < 2 * Math.abs(dy) || e.cancelable === false) return 'page';
      if (tdmTouch.atEdge || tdmTouch.selected || tdmMovesSideways()) return 'page';
      // A finger that has rested is choosing a paragraph or a word.
      return Date.now() - tdmTouch.at < 500 ? 'swipe' : 'page';
    }

    function tdmApart(e) {
      const a = e.touches[0];
      const b = e.touches[1];
      return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
    }

    // Ends what the fingers did. \`done\`: they let go; else something took it from them, and nothing
    // comes of it.
    function tdmFinish(done) {
      const gesture = tdmGesture;
      tdmGesture = 'page';
      if (gesture === 'pinch') tdmTell({ type: 'pinchEnd', scale: done ? tdmScale : null });
      if (gesture !== 'pull' && gesture !== 'swipe') return;
      document.body.style.transition = 'transform 0.25s ease-out';
      document.body.style.transform = '';
      const distance = done ? tdmDistance : 0;
      tdmTell(gesture === 'pull' ? { type: 'pullEnd', distance: distance } : { type: 'swipeEnd', next: tdmForward, distance: distance });
    }

    document.addEventListener('touchstart', function (e) {
      tdmUserTookOver();
      const now = Date.now();
      // The first finger, or several in the same moment. Of those, iOS tells in one event for each
      // piece of the page that has a finger on it.
      if (!tdmFingerDown || e.touches.length === e.changedTouches.length) {
        tdmFinish(false); // the end of the last touch may have been missed
        const finger = e.touches[0];
        tdmGesture = null;
        tdmTouch = {
          x: finger.clientX,
          y: finger.clientY,
          target: e.target,
          at: now,
          lasted: 0,
          atEdge: tdmAtEdge(finger),
          selected: tdmTextSelected(),
          // It stops what an earlier one has left moving, and is no tap then.
          stopped: now - tdmFlungAt < 100,
        };
        document.body.style.transition = 'none';
      }
      tdmFingerDown = true;
      if (e.touches.length === 1 || (e.touches.length === 2 && tdmGesture === 'spread')) return;
      // A thumb that rests on the edge while another finger scrolls is no part of a pinch.
      const pinch = window.tdmGestures.pinch && tdmGesture === null && e.touches.length === 2 &&
        now - tdmTouch.at < 500 && !tdmAtEdge(e.touches[0]) && !tdmAtEdge(e.touches[1]);
      tdmFinish(false);
      if (!pinch) return;
      tdmGesture = 'spread';
      tdmDistance = tdmApart(e);
    }, { passive: true });

    document.addEventListener('touchmove', function (e) {
      if (tdmGesture === 'page') return;
      if (tdmGesture === 'spread' || tdmGesture === 'pinch') {
        if (e.cancelable !== false) e.preventDefault();
        const apart = tdmApart(e);
        if (tdmGesture === 'spread') {
          if (Math.abs(apart - tdmDistance) < Math.max(16, 0.08 * tdmDistance)) return;
          // Counted from here, so that the size does not begin with a jump.
          tdmGesture = 'pinch';
          tdmDistance = apart;
        }
        // By the way of the fingers, not by proportion: of two that start close together the
        // first step would double the text.
        tdmScale = 1 + (apart - tdmDistance) / 200;
        tdmTell({ type: 'pinch', scale: tdmScale });
        return;
      }
      const dx = e.touches[0].clientX - tdmTouch.x;
      const dy = e.touches[0].clientY - tdmTouch.y;
      if (tdmGesture === null) {
        if (Math.hypot(dx, dy) < 8) return;
        tdmGesture = tdmDecide(e, dx, dy);
        tdmForward = dx < 0;
        if (tdmGesture === 'page') {
          tdmTarget = null;
          return;
        }
      }
      if (e.cancelable !== false) e.preventDefault();
      if (tdmGesture === 'pull') {
        tdmDistance = Math.max(0, -dy);
        document.body.style.transform = 'translateY(' + -0.4 * tdmDistance + 'px)';
        tdmTell({ type: 'pull', distance: tdmDistance });
      } else {
        // A finger that has gone back past its beginning does not swipe to the other side.
        tdmDistance = Math.max(0, tdmForward ? -dx : dx);
        document.body.style.transform = 'translateX(' + (tdmForward ? -1 : 1) * Math.min(120, 0.6 * tdmDistance) + 'px)';
        tdmTell({ type: 'swipe', next: tdmForward, distance: tdmDistance });
      }
    }, { passive: false });

    document.addEventListener('touchend', function (e) {
      tdmFingerDown = e.touches.length > 0;
      if (tdmTouch) tdmTouch.lasted = Date.now() - tdmTouch.at;
      if (tdmGesture !== null) tdmFinish(true);
    });
    // The system has taken the fingers, as for its way back.
    document.addEventListener('touchcancel', function (e) {
      tdmFingerDown = e.touches.length > 0;
      tdmFinish(false);
    });
`;

/** Tells the page which gestures there are: `previous` and `next` for a swipe, and `pinch`. */
export const gestureOptionsJs = options => `window.tdmGestures = ${JSON.stringify(options)};`;

/**
 * What comes of a tap on the text: 'bars', 'back' or 'on' for one screen, 'next' for the next
 * chapter, or null for nothing. `sides`: whether a tap at a side moves the text at the moment.
 */
export function tapAction({ zone, atStart, atEnd, rested }, { sides, hasNext }) {
  if (!sides || (zone !== 'left' && zone !== 'right')) return 'bars';
  if (zone === 'left' && !atStart) return 'back';
  if (zone === 'right' && !atEnd) return 'on';
  // Quick taps, one or more too many, must not take the reader out of the chapter; nor bring the
  // bars, whose buttons the next one would fall on.
  if (!rested) return null;
  return zone === 'right' && hasNext ? 'next' : 'bars';
}
