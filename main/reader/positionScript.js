// JavaScript injected into the chapter reader WebView to save and restore the reading
// position as a paragraph anchor (translation design, section 8.4).
//
// - Blocks are the outermost text blocks inside #workskin: paragraphs, headings, list
//   items, table rows, and divs or blockquotes that hold text directly (many AO3 works
//   use <div> with <br> instead of <p>). Translations are inserted inside blocks, so
//   the block list, and every saved anchor, stays the same when they appear. Anchor
//   indices count every block, visible or not; hidden ones are only skipped when
//   searching.
// - The anchor is the block at the top of the screen and the fraction of it scrolled
//   past; restoring scrolls back to that point. In a block with a translation, 0 to 1 is
//   the fraction of the original and 1 to 2 (1 + fraction) that of the translation, so the
//   place does not depend on whether the translation is there.
// - `progress` keeps CO3's meaning, the scroll fraction (scrollY / maxScroll), which the
//   slider also uses and which reaches 1 at the end of the chapter. The end is where the text
//   has its usual room under it: what a sheet of the reader adds to that does not count.
// - When the page changes width (the device is turned, a tablet window is resized) every
//   line breaks anew. The place read before the change is held and put back, and it stays
//   the reported one until the reader moves, so repeated changes do not add up.
// - Each report says whether the reader has moved there: `moved`. The page scrolls by itself too,
//   to put a place back or when translations come: then the saved place stays the right one, also
//   where a chapter that was read to its end has become longer. 'text' stands for the same letter
//   at the top, with another share of its block above it: the anchor is a new one, no more is read.
//
// Kept as source text: Hermes does not keep function source, so these cannot be
// written as functions and serialised with toString().

export const POSITION_SCRIPT_BODY = `
    const TDM_BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, pre, dt, dd, tr, figcaption, div, blockquote';
    const TDM_TEXT_CONTAINERS = { DIV: true, BLOCKQUOTE: true };
    const tdmFoundAt = window.scrollY; // where the page stood when this script came
    let tdmUserMoved = false;
    let tdmRestoredKey = null;
    let tdmAckPending = false;
    let tdmBlockCache = null;
    let tdmAwaited = null; // a restored place that the page cannot show yet: see tdmGoTo
    let tdmKnownAt = 0; // the scroll offset of the last report, or where this script left the page since
    let tdmTouching = false;
    let tdmTouchedAt = 0;

    // The translation in block i, and the line that says it is on its way or failed, or
    // null. Set by translationScript.
    let tdmTranslationOf = function () { return null; };
    let tdmStateLineOf = function () { return null; };
    // Whether the app scrolls the page at the moment. Set by gestureScript.
    let tdmAppScrolls = function () { return false; };
    let tdmTarget = null; // where that goes, until it is there or the page is put elsewhere
    let tdmRoom = 0; // under the text, for the reader's bars
    let tdmSheetRoom = 0; // and what is added while a sheet stands over the page
    // The scroll offset at the end of the chapter.
    function tdmMaxScroll() {
      return Math.max(0, document.body.scrollHeight - tdmSheetRoom - window.innerHeight);
    }
    // Called by the app: the room under the text, in pixels, and what a sheet adds to it.
    window.tdmSetRoom = function (room, sheet) {
      tdmRoom = room;
      tdmSheetRoom = sheet;
      document.documentElement.style.setProperty('--tdm-room', room + sheet + 'px');
    };

    // Called when the text has another size or spacing: other paragraphs show then, at the top of
    // the page without a scroll. Set by translationScript.
    let tdmOnTextResized = function () {};

    function tdmHasOwnText(el) {
      for (let n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3 && n.nodeValue.trim()) return true;
      }
      return false;
    }

    function tdmBlocks() {
      if (tdmBlockCache) return tdmBlockCache;
      const root = document.getElementById('workskin') || document.body;
      // A div or blockquote is a block only if it holds text itself and contains no
      // other block, so a wrapper with a stray line of text does not swallow the
      // paragraphs inside it.
      const all = Array.prototype.slice.call(root.querySelectorAll(TDM_BLOCK_SELECTOR))
        .filter(function (el) {
          if (!TDM_TEXT_CONTAINERS[el.tagName]) return true;
          return tdmHasOwnText(el) && !el.querySelector(TDM_BLOCK_SELECTOR);
        });
      const matched = new Set(all);
      tdmBlockCache = all.filter(function (el) {
        for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
          if (matched.has(p)) return false;
        }
        return true;
      });
      return tdmBlockCache;
    }

    // Visible blocks with their index in tdmBlocks(), measured now.
    function tdmVisibleBlocks() {
      const blocks = tdmBlocks();
      const visible = [];
      for (let i = 0; i < blocks.length; i++) {
        if (blocks[i].getClientRects().length > 0) visible.push({ index: i, el: blocks[i] });
      }
      return visible;
    }

    // Anchor for document coordinate y: the first visible block whose bottom is below y.
    function tdmAnchorAt(visible, y, scrollY) {
      let lo = 0;
      let hi = visible.length - 1;
      let found = visible.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const bottom = visible[mid].el.getBoundingClientRect().bottom + scrollY;
        if (bottom > y) {
          found = mid;
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }
      const seg = visible[found].index;
      const parts = tdmParts(visible[found].el, seg);
      const at = y - scrollY;
      const offset = parts.translation && (!parts.original || at >= parts.translation.top)
        ? 1 + Math.max(0.0001, tdmFraction(parts.translation, at))
        : tdmFraction(parts.original, at);
      return { seg: seg, offset: offset };
    }

    function tdmFraction(part, y) {
      return Math.min(1, Math.max(0, (y - part.top) / Math.max(1, part.height)));
    }

    // The space over an added line belongs to neither part.
    function tdmGapAbove(el) {
      return parseFloat(window.getComputedStyle(el).marginTop) || 0;
    }

    // Where the original and the translation of a block stand in the window. The original
    // is null in the display of translations alone. A table row has them side by side: it
    // counts as one.
    function tdmParts(el, seg) {
      const block = el.getBoundingClientRect();
      const whole = { original: { top: block.top, height: block.height }, translation: null };
      if (el.tagName === 'TR') return whole;
      const span = tdmTranslationOf(seg);
      const rect = span ? span.getBoundingClientRect() : null;
      if (!rect || !(rect.height > 0)) {
        const line = tdmStateLineOf(seg);
        const lineRect = line ? line.getBoundingClientRect() : null;
        if (lineRect && lineRect.height > 0) whole.original.height = lineRect.top - tdmGapAbove(line) - block.top;
        return whole;
      }
      return {
        original: el.firstChild === span ? null : { top: block.top, height: rect.top - tdmGapAbove(span) - block.top },
        translation: { top: rect.top, height: rect.height },
      };
    }

    // The window's coordinate of a place in a block. A part that is not shown gives way to
    // the same fraction of the other one, which is about the same sentence.
    function tdmPlaceTop(el, anchor) {
      const parts = tdmParts(el, anchor.seg);
      const inTranslation = anchor.offset > 1;
      const part = (inTranslation ? parts.translation : parts.original) || parts.original || parts.translation;
      const fraction = inTranslation ? anchor.offset - 1 : anchor.offset;
      return part.top + fraction * Math.max(1, part.height);
    }

    function tdmCurrentPosition() {
      const scrollY = window.scrollY;
      const maxScroll = tdmMaxScroll();
      // Under a sheet, a chapter that fits in the window can be scrolled past its end too.
      const progress = maxScroll > 0 ? Math.min(scrollY / maxScroll, 1) : scrollY > 0 ? 1 : 0;
      const visible = tdmVisibleBlocks();
      return { progress: progress, anchor: visible.length ? tdmAnchorAt(visible, scrollY + 1, scrollY) : null };
    }

    function tdmScrollToPosition(position) {
      const blocks = tdmBlocks();
      const anchor = position.anchor;
      const el = anchor ? blocks[anchor.seg] : null;
      if (el && el.getClientRects().length > 0) {
        window.scrollTo(0, Math.max(0, tdmPlaceTop(el, anchor) + window.scrollY - 1));
      } else {
        window.scrollTo(0, (position.progress || 0) * tdmMaxScroll());
      }
    }

    // Goes to a restored place. It is awaited as long as the page does not show it there: while its
    // translation is missing, or so many of those after it that the page is too short.
    function tdmGoTo(position) {
      tdmScrollToPosition(position);
      const anchor = position.anchor;
      const el = anchor ? tdmBlocks()[anchor.seg] : null;
      const missing = el && el.getClientRects().length > 0 &&
        ((anchor.offset > 1 && !tdmParts(el, anchor.seg).translation) || tdmPlaceTop(el, anchor) > 3);
      tdmAwaited = missing ? position : null;
      // Held at once: the window can change before the scroll reports. That report reads the place
      // again, since the heights can have changed by then.
      tdmHeld = tdmCurrentPosition();
      tdmHeldAt = null;
      tdmLetter = null;
      tdmKnownAt = window.scrollY;
    }

    let tdmWidth = window.innerWidth;
    let tdmHeight = window.innerHeight;
    let tdmHeld = null; // the place read after the last scroll
    let tdmHeldAt = null; // the scroll offset where it was put back
    let tdmLetter = null; // see tdmHoldLetter
    let tdmHolding = false;
    let tdmHoldTimers = [];
    let tdmScrollingSince = null;
    // Since the last report: a finger, a key or the slider was at work; the page stands elsewhere.
    let tdmReaderMoved = false;
    let tdmMoveNoticed = false;
    let tdmOnSettled = null;

    // Called for every scroll event; tdmReportedPosition() once the scroll has stopped.
    function tdmScrolling() {
      if (tdmScrollingSince === null) tdmScrollingSince = Date.now();
    }

    // The place to report after a scroll, and whether the reader has gone there; null while the page
    // settles into a new width.
    function tdmReportedPosition() {
      tdmScrollingSince = null;
      if (tdmHolding) return null;
      if (window.innerWidth !== tdmWidth) {
        // An iPhone turned back upright reaches its last width after the last resize event.
        if (!tdmReaderMoved) {
          tdmWidthChanged();
          return null;
        }
        tdmWidth = window.innerWidth;
        tdmHeldAt = null;
      }
      tdmNoticeMove();
      const position = tdmCurrentPosition();
      // In a chapter that fits in the window there is nowhere to go. It is the browser that moves a
      // longer one to its top, once smaller text or a sheet that closes has made it fit.
      position.moved = tdmMoveNoticed && tdmMaxScroll() > 0;
      tdmMoveNoticed = false;
      tdmReaderMoved = false;
      tdmKnownAt = window.scrollY;
      if (!tdmAwaited && tdmHeldAt !== null && Math.abs(window.scrollY - tdmHeldAt) < 2) {
        // With a letter that is held, another share of its block is above it now.
        if (tdmLetter) position.moved = position.moved || 'text';
        else if (position.progress < 1) position.anchor = tdmHeld.anchor;
        return position;
      }
      tdmHeldAt = null;
      tdmLetter = null;
      tdmHeld = position;
      return position;
    }

    // Any scroll that is not this script's own is the reader's: by a finger, but also a tap on the
    // status bar or a screen reader, which send no touch. It ends the wait for a restored place.
    function tdmNoticeMove() {
      if (Math.abs(window.scrollY - tdmKnownAt) < 2) return false;
      tdmMoveNoticed = true;
      tdmAwaited = null;
      return true;
    }

    // Goes on to the awaited place, as far as the page shows it now.
    function tdmTakeUpAwaited() {
      if (!tdmAwaited) return false;
      tdmGoTo(tdmAwaited);
      return true;
    }

    // Whether the text may change: not while the reader or the app scrolls, nor under a finger. One
    // that stays for long is a thumb on the edge.
    function tdmAtRest() {
      if (tdmAppScrolls() || (tdmTouching && Date.now() - tdmTouchedAt < 5000)) return false;
      return tdmScrollingSince === null || Math.abs(window.scrollY - tdmKnownAt) < 2;
    }

    // A translation changes the height of the paragraph at the top, without a scroll.
    // While the place is being put back, the held one is measured again too: it is a part
    // of the height of that paragraph.
    function tdmHeightsChanged() {
      if (!tdmHeld) return;
      const settling = tdmSettling();
      if (!settling && window.innerWidth !== tdmWidth) return;
      const inText = tdmHeld.progress < 1;
      tdmHeld = tdmCurrentPosition();
      // Under a sheet the text goes on past the end of the chapter.
      if (inText) tdmHeld.progress = Math.min(tdmHeld.progress, 0.9999);
      tdmHeldAt = settling ? window.scrollY : null;
    }

    // Before such a change: the held place is measured against the heights as they are.
    function tdmHeightsWillChange() {
      if (tdmHeld && tdmSettling()) tdmPutBack();
    }

    function tdmSettling() {
      return tdmHolding || (window.innerWidth !== tdmWidth && !tdmReaderMoved && !tdmFlinging());
    }

    // In the middle of a fling the held place is an old one.
    function tdmFlinging() {
      return tdmScrollingSince !== null && Date.now() - tdmScrollingSince > 150;
    }

    function tdmPutBack() {
      const letter = tdmLetter ? tdmLetter.range.getBoundingClientRect() : null;
      if (tdmAwaited) tdmGoTo(tdmAwaited);
      else if (tdmHeld.progress <= 0) window.scrollTo(0, 0);
      else if (tdmHeld.progress >= 1) window.scrollTo(0, tdmMaxScroll());
      else if (letter && letter.height > 0) window.scrollBy(0, letter.top - tdmLetter.top * letter.height);
      else tdmScrollToPosition(tdmHeld);
      tdmTarget = null;
      tdmHeldAt = window.scrollY;
      tdmKnownAt = window.scrollY;
    }

    function tdmStopHolding() {
      tdmHoldTimers.forEach(clearTimeout);
      tdmHoldTimers = [];
      tdmHolding = false;
    }

    // iOS can move the page again while its turning animation runs, hence the repeats.
    function tdmWidthChanged() {
      if (window.innerWidth === tdmWidth) {
        tdmHeightChanged();
        return;
      }
      tdmWidth = window.innerWidth;
      tdmHeight = window.innerHeight;
      tdmHold(false);
    }

    // Puts the place back now and while the page settles. In the middle of a fling only one that was
    // read this moment, and once: on Android the page glides on from there.
    function tdmHold(fresh) {
      if (!tdmHeld) return;
      if (!tdmHolding && tdmFlinging()) {
        if (fresh) tdmPutBack();
        return;
      }
      tdmStopHolding();
      tdmHolding = true;
      tdmPutBack();
      tdmHoldTimers = [100, 400, 700].map(function (delay, i, all) {
        return setTimeout(function () {
          tdmWidth = window.innerWidth;
          tdmPutBack();
          if (i < all.length - 1) return;
          tdmStopHolding();
          if (tdmOnSettled) tdmOnSettled();
        }, delay);
      });
    }
    // A higher window can reach the end of the chapter before the held place is at its top.
    // The place is held on to, for when the window is lower again.
    function tdmHeightChanged() {
      if (window.innerHeight === tdmHeight) return;
      tdmHeight = window.innerHeight;
      // At the end of the chapter the page goes with the window, before this event or after it: no move of the reader's.
      // So it does a little before the end, once the window is so high that the end is there.
      const end = tdmMaxScroll();
      const along = !!tdmHeld && (tdmHeld.progress >= 1 || tdmKnownAt >= end - 1) && window.scrollY >= end - 1;
      if (along) tdmKnownAt = Math.min(window.scrollY, end + tdmSheetRoom);
      if (tdmHolding || !tdmHeld || tdmHeld.progress <= 0 || tdmHeld.progress >= 1) return;
      // A key or the wheel can have been used before, and have found nothing to scroll.
      if (!along && tdmReaderMoved && tdmFlinging()) return;
      tdmPutBack();
    }
    window.addEventListener('resize', tdmWidthChanged);

    function tdmTextChanged(fresh) {
      // At the end of a chapter it is the text that is being read, not the end.
      if (tdmHeld && tdmHeld.progress >= 1) tdmHeld = { progress: 0.9999, anchor: tdmHeld.anchor };
      tdmHold(fresh);
      tdmOnTextResized();
    }
    // Called by the app: the text has another size, spacing or font, without a resize.
    window.tdmTextResized = function () { tdmTextChanged(false); };
    // The same for a change that the app makes in the open page.
    window.tdmChangeText = function (change) {
      // The page can have moved on from the held place, and still be moving.
      if (!tdmHolding && tdmNoticeMove()) tdmHeld = tdmCurrentPosition();
      tdmHoldLetter();
      change();
      tdmTextChanged(true);
    };
    // And for one that comes by itself.
    window.tdmChangeTextAtRest = function (change) {
      if (tdmAtRest()) window.tdmChangeText(change);
      else setTimeout(window.tdmChangeTextAtRest, 200, change);
    };

    // In a block higher than the window, such as a chapter with line breaks instead of paragraphs, a
    // share of the height is a poor measure once the lines break anew: a letter is held there.
    function tdmHoldLetter() {
      // The one held is still there where the page was put back to it.
      if (tdmLetter && tdmHeldAt !== null && Math.abs(window.scrollY - tdmHeldAt) < 2) return;
      tdmLetter = null;
      // The top of the page stays the top.
      const block = tdmHeld && tdmHeld.anchor && tdmHeld.progress > 0 ? tdmBlocks()[tdmHeld.anchor.seg] : null;
      if (!block || block.getBoundingClientRect().height <= window.innerHeight) return;
      // An empty line has none.
      for (let y = 1; y < 100 && !tdmLetter; y += 10) {
        const range = document.caretRangeFromPoint(window.innerWidth / 2, y);
        if (!range || range.startContainer.nodeType !== 3 || !block.contains(range.startContainer)) continue;
        const end = Math.max(1, range.startOffset);
        range.setStart(range.startContainer, end - 1);
        range.setEnd(range.startContainer, end);
        const rect = range.getBoundingClientRect();
        // By its own height, which changes with the text.
        if (rect.height > 0) tdmLetter = { range: range, top: rect.top / rect.height };
      }
    }
    // A tap, such as the one that shows the bars, leaves the page where it was.
    window.addEventListener('touchend', function (e) {
      tdmTouching = !!(e && e.touches && e.touches.length > 0);
      if (tdmScrollingSince === null) tdmReaderMoved = false;
    }, { passive: true });
    window.addEventListener('touchstart', function () {
      tdmTouching = true;
      tdmTouchedAt = Date.now();
    }, { passive: true });
    window.addEventListener('touchcancel', function () { tdmTouching = false; }, { passive: true });
    // A trackpad or a mouse scrolls without touching.
    window.addEventListener('wheel', tdmReaderScrolls, { passive: true });

    function tdmAcknowledge() {
      tdmAckPending = false;
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'restored', key: TDM_CHAPTER_KEY }));
      }
    }

    // Whether the page stands further on than a saved place.
    function tdmPast(position) {
      const el = position.anchor ? tdmBlocks()[position.anchor.seg] : null;
      return el && el.getClientRects().length > 0
        ? tdmPlaceTop(el, position.anchor) < 1
        : tdmCurrentPosition().progress > position.progress;
    }

    // Applies a saved position once per page, never after the reader has moved the page, and
    // acknowledges only when the layout has settled (images loaded). A mere tap moves nothing.
    // On Android this script comes only after the last picture: whoever has read on from the saved
    // place by then was not heard, and stays there, too. Whoever is before it was on the way, also
    // with a finger on the page that has not scrolled it since.
    function tdmRestorePosition(position) {
      if (!position || position.key !== TDM_CHAPTER_KEY) return;
      const scrolled = tdmUserMoved && Math.abs(window.scrollY - tdmFoundAt) >= 2;
      const taken = window.scrollY > 0 && (scrolled || tdmPast(position));
      if (tdmRestoredKey === TDM_CHAPTER_KEY || taken) {
        // Already applied (an acknowledgement may still be waiting for images) or the
        // reader has taken over: do not move them.
        if (!tdmAckPending) tdmAcknowledge();
        if (tdmRestoredKey === TDM_CHAPTER_KEY) return;
        // The app has taken no report until now.
        tdmRestoredKey = TDM_CHAPTER_KEY;
        tdmMoveNoticed = true;
        if (tdmOnSettled) tdmOnSettled();
        return;
      }
      tdmRestoredKey = TDM_CHAPTER_KEY;
      tdmGoTo(position);
      const placedAt = window.scrollY;
      if (document.readyState === 'complete') {
        tdmAcknowledge();
      } else {
        tdmAckPending = true;
        window.addEventListener('load', function () {
          if (!tdmUserMoved || Math.abs(window.scrollY - placedAt) < 2) tdmGoTo(position);
          if (tdmAckPending) tdmAcknowledge();
        }, { once: true });
      }
    }

    // The reader touched the screen or used the slider: their position wins, and saving
    // starts now even if images are still loading.
    function tdmUserTookOver() {
      tdmUserMoved = true;
      tdmReaderMoved = true;
      tdmStopHolding();
      if (tdmAckPending) tdmAcknowledge();
    }

    // The same for what surely scrolls: the slider, a key, a wheel.
    function tdmReaderScrolls() {
      tdmUserTookOver();
      tdmAwaited = null;
      tdmTarget = null;
    }
`;

export function positionScript(chapterKey) {
  const key = JSON.stringify(String(chapterKey)).replace(/</g, '\\u003c');
  return `const TDM_CHAPTER_KEY = ${key};\n${POSITION_SCRIPT_BODY}`;
}
