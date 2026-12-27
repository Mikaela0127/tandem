// JavaScript injected into the chapter reader WebView for bilingual reading
// (translation design, sections 6.1 and 8). Injected after positionScript, whose block
// list (tdmBlocks) it shares: a segment's index is its block index, the same number
// the saved reading anchor uses.
//
// - Nothing is sent to React Native until React Native asks (`init`), so a chapter
//   read without translation never crosses the bridge.
// - Translations are built with DOM calls only: text nodes, <br>, and fresh inline
//   elements for the markers the source had. Nothing from a provider is assigned to
//   innerHTML; model output is untrusted input to a page that runs JavaScript.
// - Commands come through window.tdmTrCommand, not CO3's onMessageFromReactNative,
//   which logs every payload (chapter text and translations must not reach a log).
// - They are obeyed in their order, and only while the page is at rest. New text would end a
//   scroll of the app's on its way, and a finger on text that is taken out of the page is not
//   heard of any more.
// - A credit line some engines' terms ask for (see main/translation/attribution.ts) sits
//   above #workskin, outside the block list. Its text is init's optional
//   labels.attribution; each apply's `credit` says whether the translations shown need
//   it (React Native decides, by the provider that made each one).
//
// Kept as source text: Hermes does not keep function source.
import { HAN, LETTER } from '../translation/batch';

export const TRANSLATION_SCRIPT_BODY = `
    const TDM_TR_INLINE = { EM: 1, I: 1, STRONG: 1, B: 1, U: 1, S: 1, DEL: 1, SUP: 1, SUB: 1, SMALL: 1 };
    const TDM_TR_DROP = { IMG: 1, AUDIO: 1, VIDEO: 1, IFRAME: 1, SCRIPT: 1, STYLE: 1, PICTURE: 1, SVG: 1,
      OBJECT: 1, EMBED: 1, CANVAS: 1, NOSCRIPT: 1, TEMPLATE: 1, BUTTON: 1, INPUT: 1, SELECT: 1, TEXTAREA: 1 };
    const TDM_TR_EXCLUDE = 'pre, code, script, style, .landmark';
    const TDM_TR_LETTER = /${LETTER}/;
    const TDM_TR_LETTERS = /${LETTER}/g;
    const TDM_TR_HAN = /${HAN}/g;
    const TDM_TR_LONG_PRESS_MS = 550;
    // styleEl and attrEl: the nodes this script made. Chapter HTML may carry the same
    // ids, so they are never looked up by id alone.
    const tdmTr = {
      inited: false, target: 'zh-Hant', mode: 'bilingual', style: 'plain',
      labels: { retry: 'Retry', declined: 'Declined', stale: 'Update', attribution: '' }, segs: {}, suppressClick: false,
      styleEl: null, attrEl: null,
    };

    function tdmTrPost(message) {
      message.key = TDM_CHAPTER_KEY;
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
    }

    function tdmTrEscape(s) {
      return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // Source text of a block in the segment format (6.1): inline formatting becomes
    // numbered markers <iN>...</iN>, <br> becomes a line break, links and spans become
    // their text, embedded media is dropped, < > & are escaped. Returns the marker table.
    // AO3 writes a line end after each <br>, and the text has both: it is what the kept
    // translations are found by. breaks tells for each run of line breaks in the text how
    // many the reader sees, 1 or 2; plainBreaks the same for the text without its markers,
    // where two runs with a marker between them are one.
    function tdmTrSourceText(el) {
      const markers = {};
      let count = 0;
      function walk(node) {
        let out = '';
        for (let c = node.firstChild; c; c = c.nextSibling) {
          if (c.nodeType === 3) {
            out += tdmTrEscape(c.nodeValue.replace(/\\u2028/g, ' '));
          } else if (c.nodeType === 1) {
            const tag = c.tagName;
            if (c.classList && (c.classList.contains('tdm-tr') || c.classList.contains('tdm-st'))) continue;
            if (TDM_TR_DROP[tag]) continue;
            if (tag === 'BR') { out += '\\u2028'; continue; }
            const inner = walk(c);
            if (TDM_TR_INLINE[tag] && inner.trim()) {
              count += 1;
              const name = 'i' + count;
              markers[name] = tag;
              out += '<' + name + '>' + inner + '</' + name + '>';
            } else {
              out += inner;
            }
          }
        }
        return out;
      }
      const raw = walk(el);
      const text = raw
        .replace(/\\u2028/g, '\\n')
        .split('\\n')
        .map(function (line) { return line.replace(/[^\\S\\n]+/g, ' ').trim(); })
        .join('\\n')
        .replace(/\\n{3,}/g, '\\n\\n')
        .trim();
      function breaksOf(s) {
        return (s.trim().match(/[\\n\\u2028]\\s*/g) || []).map(function (run) {
          return run.split('\\u2028').length > 2 ? 2 : 1;
        });
      }
      return {
        text: text,
        markers: markers,
        breaks: breaksOf(raw),
        plainBreaks: breaksOf(raw.replace(/<\\/?i\\d+>/g, '')),
      };
    }

    // What a text says, without the letters of its markers and entities.
    function tdmTrPlain(text) {
      return text.replace(/<\\/?i\\d+>/g, '').replace(/&(lt|gt|amp);/g, ' ');
    }

    // Share of a text's letters that are Han characters.
    function tdmTrHanShare(text) {
      const plain = tdmTrPlain(text);
      const letters = (plain.match(TDM_TR_LETTERS) || []).length;
      if (!letters) return 0;
      return (plain.match(TDM_TR_HAN) || []).length / letters;
    }

    function tdmTrKind(el) {
      if (el.closest('.summary')) return 'summary';
      if (el.closest('.notes')) return 'notes';
      if (/^H[1-6]$/.test(el.tagName)) return 'title';
      return 'body';
    }

    // AO3's headings of work and chapter, which the page hides (fetchChapter.js). What the author
    // wrote is in .userstuff, whatever its class.
    function tdmTrHeading(el) {
      const heading = el.closest('.title, .byline');
      return !!heading && !heading.closest('.userstuff');
    }

    // Segments of the chapter: blocks with letters that are not already mostly Chinese,
    // outside code and hidden page furniture.
    function tdmTrCollect() {
      const blocks = tdmBlocks();
      const out = [];
      for (let i = 0; i < blocks.length; i++) {
        const el = blocks[i];
        if (el.closest(TDM_TR_EXCLUDE) || tdmTrHeading(el)) continue;
        const src = tdmTrSourceText(el);
        if (!TDM_TR_LETTER.test(tdmTrPlain(src.text)) || tdmTrHanShare(src.text) > 0.5) continue;
        tdmTr.segs[i] = { el: el, markers: src.markers, breaks: src.breaks, plainBreaks: src.plainBreaks, tr: null, st: null, orig: null };
        el.setAttribute('data-seg', String(i));
        out.push({ seg: i, text: src.text, kind: tdmTrKind(el) });
      }
      return out;
    }

    // A translation has the line breaks of the text that was sent: no more of them than the
    // reader sees in the original (breaks; plainBreaks where its markers are gone or moved).
    function tdmTrFewerBreaks(text, breaks, plainBreaks) {
      const run = /\\n(?:[^\\S\\n]*\\n)*/g;
      const count = (text.match(run) || []).length;
      const known = [breaks, plainBreaks].filter(function (list) { return list.length === count; })[0];
      if (!known && plainBreaks.indexOf(2) >= 0) return text;
      let i = 0;
      return text.replace(run, function (found) {
        const wanted = known ? known[i++] : 1;
        return found.split('\\n').length - 1 > wanted ? (wanted === 2 ? '\\n\\n' : '\\n') : found;
      });
    }

    // Builds a translation from reply text in the segment format. Only markers the
    // source had become elements; anything else stays text.
    function tdmTrBuild(doc, reply, markers, breaks, plainBreaks) {
      const text = breaks ? tdmTrFewerBreaks(reply, breaks, plainBreaks || breaks) : reply;
      const root = doc.createElement('span');
      root.className = 'tdm-tr';
      const stack = [{ el: root, name: null }];
      const re = /<(\\/?)(i\\d+)>|\\n|&(lt|gt|amp);|[^<\\n&]+|[<&]/g;
      let m;
      while ((m = re.exec(text))) {
        const top = stack[stack.length - 1];
        if (m[2]) {
          const name = m[2];
          if (!m[1]) {
            const tag = markers[name];
            if (tag && TDM_TR_INLINE[tag]) {
              const e = doc.createElement(tag.toLowerCase());
              top.el.appendChild(e);
              stack.push({ el: e, name: name });
            }
          } else if (stack.length > 1 && top.name === name) {
            stack.pop();
          }
        } else if (m[0] === '\\n') {
          top.el.appendChild(doc.createElement('br'));
        } else if (m[3]) {
          top.el.appendChild(doc.createTextNode(m[3] === 'lt' ? '<' : m[3] === 'gt' ? '>' : '&'));
        } else {
          top.el.appendChild(doc.createTextNode(m[0]));
        }
      }
      return root;
    }

    tdmTranslationOf = function (seg) {
      const s = tdmTr.segs[seg];
      return s && s.tr ? s.tr : null;
    };
    tdmStateLineOf = function (seg) {
      const s = tdmTr.segs[seg];
      return s && s.st ? s.st : null;
    };

    // Runs fn, then scrolls so the text at the top of the screen stays where it was. A
    // place restored within a translation is taken up when that translation arrives.
    function tdmTrKeepPlace(fn) {
      tdmHeightsWillChange();
      tdmNoticeMove();
      let ref = null;
      let place = null;
      let before = 0;
      if (window.scrollY > 0) {
        const visible = tdmVisibleBlocks();
        if (visible.length) {
          place = tdmAnchorAt(visible, window.scrollY + 1, window.scrollY);
          ref = tdmBlocks()[place.seg];
          before = tdmPlaceTop(ref, place);
        }
      }
      fn();
      if (!tdmTakeUpAwaited() && ref) {
        const delta = tdmPlaceTop(ref, place) - before;
        if (delta) window.scrollBy(0, delta);
      }
      tdmKnownAt = window.scrollY;
      tdmHeightsChanged();
    }

    // Translation-only: the block's own nodes move into a fragment kept aside. A translation has
    // neither pictures nor links, so a block with one keeps its own, unless the reader hides them.
    function tdmTrHideOriginal(s, asked) {
      if (s.orig || !s.tr || (!asked && s.el.querySelector('img, a[href]'))) return;
      const frag = document.createDocumentFragment();
      let c = s.el.firstChild;
      while (c) {
        const next = c.nextSibling;
        if (c !== s.tr && c !== s.st) frag.appendChild(c);
        c = next;
      }
      s.orig = frag;
    }

    function tdmTrShowOriginal(s) {
      if (!s.orig) return;
      s.el.insertBefore(s.orig, s.el.firstChild);
      s.orig = null;
    }

    function tdmTrSetState(s, state) {
      if (s.st) { s.st.remove(); s.st = null; }
      if (!state || state === 'done' || state === 'none') return;
      const st = document.createElement('span');
      st.className = 'tdm-st tdm-st-' + state;
      if (state === 'failed' || state === 'declined' || state === 'stale') {
        const chip = document.createElement('span');
        chip.className = 'tdm-chip';
        chip.setAttribute('data-tdm-action', state === 'failed' ? 'retry' : state);
        chip.appendChild(document.createTextNode(tdmTr.labels[state === 'failed' ? 'retry' : state]));
        st.appendChild(chip);
      }
      s.el.appendChild(st);
      s.st = st;
    }

    // The credit an engine's terms ask for (text from init's labels.attribution, shown
    // while React Native says the translations on the page need it): one muted line
    // above the chapter, before #workskin, so the block list and saved anchors do not
    // change. Made or removed with each apply (create), its text kept up to date by
    // init, removed when the text is empty or translation is turned off. Callers keep
    // the reader's place.
    function tdmTrAttribution(doc, text, create) {
      let line = tdmTr.attrEl && tdmTr.attrEl.isConnected ? tdmTr.attrEl : null;
      if (!text) {
        if (line) line.remove();
        tdmTr.attrEl = null;
        return;
      }
      if (!line) {
        if (!create) return;
        line = doc.createElement('div');
        line.id = 'tdm-tr-attr';
        line.className = 'tdm-attr';
        const root = doc.getElementById('workskin');
        if (root && root.parentNode) root.parentNode.insertBefore(line, root);
        else doc.body.insertBefore(line, doc.body.firstChild);
        tdmTr.attrEl = line;
      }
      if (line.textContent !== text) line.textContent = text;
    }

    // credit: whether the translations shown after this apply need the credit line.
    function tdmTrApply(items, credit) {
      tdmTrKeepPlace(function () {
        let applied = 0;
        for (let i = 0; i < items.length; i++) {
          const s = tdmTr.segs[items[i].seg];
          if (!s || typeof items[i].text !== 'string') continue;
          applied += 1;
          const span = tdmTrBuild(document, items[i].text, s.markers, s.breaks, s.plainBreaks);
          span.setAttribute('lang', tdmTr.target);
          tdmTrShowOriginal(s);
          if (s.tr) { s.el.insertBefore(span, s.tr); s.tr.remove(); } else s.el.appendChild(span);
          s.tr = span;
          tdmTrSetState(s, null);
          s.el.classList.add('tdm-has-tr');
          if (tdmTr.mode === 'translation') tdmTrHideOriginal(s);
        }
        if (applied) tdmTrAttribution(document, credit ? tdmTr.labels.attribution : '', true);
      });
    }

    function tdmTrStates(items) {
      tdmTrKeepPlace(function () {
        for (let i = 0; i < items.length; i++) {
          const s = tdmTr.segs[items[i].seg];
          if (s) tdmTrSetState(s, items[i].state);
        }
      });
    }

    function tdmTrSetMode(mode, style) {
      if (mode === 'original' || mode === 'bilingual' || mode === 'translation') tdmTr.mode = mode;
      if (style === 'plain' || style === 'muted' || style === 'bar') tdmTr.style = style;
      const cls = document.body.classList;
      tdmTrKeepPlace(function () {
        ['original', 'bilingual', 'translation'].forEach(function (m) { cls.toggle('tdm-mode-' + m, m === tdmTr.mode); });
        ['plain', 'muted', 'bar'].forEach(function (s) { cls.toggle('tdm-style-' + s, s === tdmTr.style); });
        Object.keys(tdmTr.segs).forEach(function (k) {
          const s = tdmTr.segs[k];
          if (tdmTr.mode === 'translation') tdmTrHideOriginal(s); else tdmTrShowOriginal(s);
        });
      });
    }

    // Translation off: every trace removed, originals back in place.
    function tdmTrClear() {
      tdmTrKeepPlace(function () {
        Object.keys(tdmTr.segs).forEach(function (k) {
          const s = tdmTr.segs[k];
          tdmTrShowOriginal(s);
          if (s.tr) { s.tr.remove(); s.tr = null; }
          tdmTrSetState(s, null);
          s.el.classList.remove('tdm-has-tr');
        });
        tdmTrAttribution(document, '', false);
      });
      tdmTr.mode = 'original';
      tdmTrSetMode('original', null);
    }

    // Line height and font of a translation follow the reader's settings (typeCss.js).
    function tdmTrInstallStyle() {
      if (tdmTr.styleEl) return;
      const style = document.createElement('style');
      style.id = 'tdm-tr-style';
      tdmTr.styleEl = style;
      style.textContent = [
        'body { overflow-anchor: none; }',
        '#workskin .tdm-tr { display: block; margin-top: 0.35em; line-height: var(--tdm-tr-line, 1.75); }',
        '#workskin .tdm-tr:lang(zh-Hant) { font-family: var(--tdm-tr-hant, "PingFang TC", "Noto Sans CJK TC", "Source Han Sans TC", sans-serif); }',
        '#workskin .tdm-tr:lang(zh-Hans) { font-family: var(--tdm-tr-hans, "PingFang SC", "Noto Sans CJK SC", "Source Han Sans SC", sans-serif); }',
        'body.tdm-style-muted #workskin .tdm-tr { color: var(--secondary-text-color, #6b7280); font-size: 95%; }',
        'body.tdm-style-bar #workskin .tdm-tr { border-left: 2px solid var(--primary-color, #3b82f6); padding-left: 0.6em; }',
        'body.tdm-mode-original #workskin .tdm-tr, body.tdm-mode-original #workskin .tdm-st, body.tdm-mode-original .tdm-attr { display: none; }',
        '.tdm-attr { display: block; margin: 0 0 1em; font-size: 75%; line-height: 1.4; color: var(--secondary-text-color, #6b7280); }',
        'body.tdm-mode-translation #workskin [data-seg]:not(.tdm-has-tr) { opacity: 0.6; }',
        '#workskin .tdm-st { display: block; margin-top: 0.35em; font-size: 80%; color: var(--secondary-text-color, #6b7280); }',
        '#workskin .tdm-st-waiting { height: 0.5em; border-radius: 3px; background: linear-gradient(90deg, transparent, var(--border-color, #e5e7eb), transparent); background-size: 200% 100%; animation: tdm-shimmer 1.2s linear infinite; }',
        '@keyframes tdm-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }',
        '#workskin .tdm-chip { display: inline-block; padding: 0.1em 0.7em; border: 1px solid var(--border-color, #e5e7eb); border-radius: 1em; }',
        '#workskin .tdm-st-stale .tdm-chip { font-size: 90%; padding: 0 0.6em; opacity: 0.8; }',
      ].join('\\n');
      document.head.appendChild(style);
    }

    let tdmTrVisibleTimer = null;
    function tdmTrReportVisible() {
      if (!tdmTr.inited) return;
      clearTimeout(tdmTrVisibleTimer);
      tdmTrVisibleTimer = setTimeout(function () {
        const visible = tdmVisibleBlocks();
        if (!visible.length) return;
        const y = window.scrollY;
        const first = tdmAnchorAt(visible, y + 1, y).seg;
        const last = tdmAnchorAt(visible, y + window.innerHeight, y).seg;
        tdmTrPost({ type: 'tr:visible', first: first, last: last });
      }, 200);
    }
    window.addEventListener('scroll', tdmTrReportVisible, { passive: true });
    tdmOnTextResized = tdmTrReportVisible;

    // Long press on a paragraph opens React Native's sheet; the click that ends it must
    // not toggle the reader bars. Chips handle their own taps. Both run in the capture
    // phase, before CO3's tap handler.
    let tdmTrPressTimer = null;
    let tdmTrPressStart = null;
    document.addEventListener('touchstart', function (e) {
      clearTimeout(tdmTrPressTimer);
      // Only a click of the long press's own gesture is swallowed. Android fires none
      // after a long press, so the flag must not outlive the gesture.
      tdmTr.suppressClick = false;
      if (!tdmTr.inited || e.touches.length !== 1) return;
      const block = e.target.closest && e.target.closest('[data-seg]');
      if (!block) return;
      tdmTrPressStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      tdmTrPressTimer = setTimeout(function () {
        tdmTr.suppressClick = true;
        tdmTrPost({ type: 'tr:longpress', seg: Number(block.getAttribute('data-seg')) });
      }, TDM_TR_LONG_PRESS_MS);
    }, { passive: true, capture: true });
    document.addEventListener('touchmove', function (e) {
      if (!tdmTrPressStart || !e.touches.length) return;
      if (Math.abs(e.touches[0].clientX - tdmTrPressStart.x) > 10 || Math.abs(e.touches[0].clientY - tdmTrPressStart.y) > 10) {
        clearTimeout(tdmTrPressTimer);
        tdmTrPressStart = null;
      }
    }, { passive: true, capture: true });
    function tdmTrPressEnd() {
      clearTimeout(tdmTrPressTimer);
      tdmTrPressStart = null;
    }
    document.addEventListener('touchend', tdmTrPressEnd, { passive: true, capture: true });
    document.addEventListener('touchcancel', tdmTrPressEnd, { passive: true, capture: true });
    document.addEventListener('click', function (e) {
      if (tdmTr.suppressClick) {
        tdmTr.suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const chip = e.target.closest && e.target.closest('[data-tdm-action]');
      const block = chip && chip.closest('[data-seg]');
      if (!block) return;
      e.preventDefault();
      e.stopPropagation();
      tdmTrPost({ type: 'tr:' + chip.getAttribute('data-tdm-action'), seg: Number(block.getAttribute('data-seg')) });
    }, true);

    const tdmTrWaiting = [];
    let tdmTrTimer = null;
    window.tdmTrCommand = function (cmd) {
      if (!cmd || cmd.key !== TDM_CHAPTER_KEY) return;
      tdmTrWaiting.push(cmd);
      tdmTrObeyWaiting();
    };
    function tdmTrObeyWaiting() {
      clearTimeout(tdmTrTimer);
      while (tdmTrWaiting.length > 0 && tdmAtRest()) tdmTrObey(tdmTrWaiting.shift());
      if (tdmTrWaiting.length > 0) tdmTrTimer = setTimeout(tdmTrObeyWaiting, 100);
    }

    function tdmTrObey(cmd) {
      switch (cmd.cmd) {
        case 'init':
          tdmTrInstallStyle();
          if (cmd.target === 'zh-Hans' || cmd.target === 'zh-Hant') tdmTr.target = cmd.target;
          if (cmd.labels) {
            tdmTr.labels = {
              retry: String(cmd.labels.retry),
              declined: String(cmd.labels.declined),
              stale: String(cmd.labels.stale || tdmTr.labels.stale),
              // Optional: a sender without it shows no credit line.
              attribution: typeof cmd.labels.attribution === 'string' ? cmd.labels.attribution : '',
            };
            if (tdmTr.attrEl) {
              tdmTrKeepPlace(function () { tdmTrAttribution(document, tdmTr.labels.attribution, false); });
            }
          }
          if (!tdmTr.inited) {
            tdmTr.inited = true;
            tdmTrSetMode(cmd.mode, cmd.style);
            tdmTrPost({ type: 'tr:segments', segments: tdmTrCollect() });
          } else {
            // Again (translation turned back on, another target): same segments, read
            // from the blocks with their originals in place.
            tdmTrSetMode('bilingual', cmd.style);
            tdmTrPost({ type: 'tr:segments', segments: Object.keys(tdmTr.segs).map(function (k) {
              const s = tdmTr.segs[k];
              return { seg: Number(k), text: tdmTrSourceText(s.el).text, kind: tdmTrKind(s.el) };
            }) });
            tdmTrSetMode(cmd.mode, cmd.style);
          }
          tdmTrReportVisible();
          break;
        // A sender that never sets credit (the whole-work host) shows no credit line.
        case 'apply': if (Array.isArray(cmd.items)) tdmTrApply(cmd.items, cmd.credit === true); break;
        case 'state': if (Array.isArray(cmd.items)) tdmTrStates(cmd.items); break;
        case 'mode': tdmTrSetMode(cmd.mode, cmd.style); break;
        case 'clear': tdmTrClear(); break;
        case 'toggleOriginal': {
          const s = tdmTr.segs[cmd.seg];
          if (s) tdmTrKeepPlace(function () { if (s.orig) tdmTrShowOriginal(s); else tdmTrHideOriginal(s, true); });
          break;
        }
      }
    }
`;

export function translationScript() {
  return TRANSLATION_SCRIPT_BODY;
}

// The JavaScript React Native injects to deliver one command. JSON is valid JavaScript;
// U+2028 and U+2029 are escaped for older engines.
export function translationCommandJs(command) {
  const json = JSON.stringify(command).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `if (window.tdmTrCommand) { window.tdmTrCommand(${json}); } true;`;
}
