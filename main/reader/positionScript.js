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
//   past; restoring scrolls back to that point.
// - `progress` keeps CO3's meaning, the scroll fraction (scrollY / maxScroll), which the
//   slider also uses and which reaches 1 at the end of the chapter.
//
// Kept as source text: Hermes does not keep function source, so these cannot be
// written as functions and serialised with toString().

export const POSITION_SCRIPT_BODY = `
    const TDM_BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, pre, dt, dd, tr, figcaption, div, blockquote';
    const TDM_TEXT_CONTAINERS = { DIV: true, BLOCKQUOTE: true };
    let tdmUserMoved = false;
    let tdmRestoredKey = null;
    let tdmAckPending = false;
    let tdmBlockCache = null;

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
      const rect = visible[found].el.getBoundingClientRect();
      const top = rect.top + scrollY;
      const offset = Math.min(1, Math.max(0, (y - top) / Math.max(1, rect.height)));
      return { seg: visible[found].index, offset: offset };
    }

    function tdmCurrentPosition() {
      const scrollY = window.scrollY;
      const maxScroll = Math.max(0, document.body.scrollHeight - window.innerHeight);
      const progress = maxScroll > 0 ? Math.min(scrollY / maxScroll, 1) : 0;
      const visible = tdmVisibleBlocks();
      return { progress: progress, anchor: visible.length ? tdmAnchorAt(visible, scrollY + 1, scrollY) : null };
    }

    function tdmScrollToPosition(position) {
      const blocks = tdmBlocks();
      const anchor = position.anchor;
      const el = anchor ? blocks[anchor.seg] : null;
      if (el && el.getClientRects().length > 0) {
        const rect = el.getBoundingClientRect();
        const y = rect.top + window.scrollY + anchor.offset * Math.max(1, rect.height) - 1;
        window.scrollTo(0, Math.max(0, y));
      } else {
        const maxScroll = Math.max(0, document.body.scrollHeight - window.innerHeight);
        window.scrollTo(0, (position.progress || 0) * maxScroll);
      }
    }

    function tdmAcknowledge() {
      tdmAckPending = false;
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'restored', key: TDM_CHAPTER_KEY }));
      }
    }

    // Applies a saved position once per page, never after the reader has moved, and
    // acknowledges only when the layout has settled (images loaded).
    function tdmRestorePosition(position) {
      if (!position || position.key !== TDM_CHAPTER_KEY) return;
      if (tdmRestoredKey === TDM_CHAPTER_KEY || tdmUserMoved) {
        // Already applied (an acknowledgement may still be waiting for images) or the
        // reader has taken over: do not move them.
        if (!tdmAckPending) tdmAcknowledge();
        return;
      }
      tdmRestoredKey = TDM_CHAPTER_KEY;
      tdmScrollToPosition(position);
      if (document.readyState === 'complete') {
        tdmAcknowledge();
      } else {
        tdmAckPending = true;
        window.addEventListener('load', function () {
          if (!tdmUserMoved) tdmScrollToPosition(position);
          if (tdmAckPending) tdmAcknowledge();
        }, { once: true });
      }
    }

    // The reader touched the screen or used the slider: their position wins, and saving
    // starts now even if images are still loading.
    function tdmUserTookOver() {
      tdmUserMoved = true;
      if (tdmAckPending) tdmAcknowledge();
    }
`;

export function positionScript(chapterKey) {
  const key = JSON.stringify(String(chapterKey)).replace(/</g, '\\u003c');
  return `const TDM_CHAPTER_KEY = ${key};\n${POSITION_SCRIPT_BODY}`;
}
