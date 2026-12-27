/* eslint-disable no-new-func -- the bridge is a source string; the tests load it as the WebView would */
import { POSITION_SCRIPT_BODY } from '../main/reader/positionScript';
import { TRANSLATION_SCRIPT_BODY, translationCommandJs } from '../main/reader/translationScript';

let currentBody = null;

// A minimal DOM: enough for the bridge's pure helpers. Without replaceWith: the web view that
// Android 7.0 came with has none.
class Node {
  constructor(nodeType, tagName, nodeValue) {
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.nodeValue = nodeValue;
    this.childNodes = [];
    this.parent = null;
    this.className = '';
  }
  get firstChild() {
    return this.childNodes[0] || null;
  }
  get nextSibling() {
    if (!this.parent) return null;
    const list = this.parent.childNodes;
    return list[list.indexOf(this) + 1] || null;
  }
  get classList() {
    const list = () => this.className.split(' ').filter(Boolean);
    return {
      contains: c => list().includes(c),
      add: c => {
        if (!list().includes(c)) this.className = [...list(), c].join(' ');
      },
      remove: c => {
        this.className = list().filter(x => x !== c).join(' ');
      },
      toggle(c, on) {
        if (on) this.add(c); else this.remove(c);
      },
    };
  }
  setAttribute(name, value) {
    this.attributes = { ...this.attributes, [name]: String(value) };
  }
  // Names of elements, each with one attribute at most: 'img, a[href]'.
  querySelector(names) {
    const wanted = names.split(', ').map(name => name.split(/[[\]]/));
    for (const c of this.childNodes) {
      const hit = wanted.some(([tag, attribute]) => c.tagName === tag.toUpperCase() && (!attribute || c.attributes?.[attribute]));
      const found = hit ? c : c.querySelector(names);
      if (found) return found;
    }
    return null;
  }
  appendChild(c) {
    return this.insertBefore(c, null);
  }
  get parentNode() {
    return this.parent;
  }
  // In the document: under the <body> of the page made last (one document at a time).
  get isConnected() {
    for (let n = this; n; n = n.parent) if (n === currentBody) return true;
    return false;
  }
  insertBefore(c, ref) {
    for (const one of c.nodeType === 11 ? [...c.childNodes] : [c]) {
      one.remove();
      one.parent = this;
      this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, one);
    }
    return c;
  }
  remove() {
    if (!this.parent) return;
    const list = this.parent.childNodes;
    list.splice(list.indexOf(this), 1);
    this.parent = null;
  }
  get textContent() {
    return this.nodeType === 3 ? this.nodeValue : this.childNodes.map(c => c.textContent).join('');
  }
  set textContent(text) {
    this.childNodes = [];
    this.appendChild(new Node(3, undefined, text));
  }
}

const doc = {
  createElement: tag => new Node(1, tag.toUpperCase()),
  createTextNode: text => new Node(3, undefined, text),
  createDocumentFragment: () => new Node(11),
};

// el('p', 'text', el('em', 'x'), ...) ; strings become text nodes.
function el(tag, ...children) {
  const n = doc.createElement(tag);
  for (const c of children) n.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
  return n;
}

function html(n) {
  if (n.nodeType === 3) return n.nodeValue.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inner = n.childNodes.map(html).join('');
  const tag = n.tagName.toLowerCase();
  if (tag === 'br') return '<br>';
  const cls = n.className ? ` class="${n.className}"` : '';
  return `<${tag}${cls}>${inner}</${tag}>`;
}

const bridge = new Function(
  'window',
  'document',
  `const TDM_CHAPTER_KEY = "1:2";\n${POSITION_SCRIPT_BODY}\n${TRANSLATION_SCRIPT_BODY}\n` +
    'return { tdmTrSourceText, tdmTrHanShare, tdmTrBuild, tdmTrAttribution };',
)({ addEventListener() {} }, { addEventListener() {} });

describe('source text', () => {
  test('inline formatting becomes markers; br a line break; links their text; media dropped', () => {
    const p = el(
      'p',
      'She  ',
      el('em', 'did not'),
      ' look',
      el('br'),
      'back & <forth> ',
      el('a', 'here'),
      el('img'),
      '.',
    );
    expect(bridge.tdmTrSourceText(p)).toEqual({
      text: 'She <i1>did not</i1> look\nback &amp; &lt;forth&gt; here.',
      markers: { i1: 'EM' },
      breaks: [1],
      plainBreaks: [1],
    });
  });

  test('nested markers keep distinct names; empty formatting is not a marker', () => {
    const p = el('p', el('strong', el('em', 'Run'), '!'), ' ', el('i', ' '), 'now');
    const { text, markers } = bridge.tdmTrSourceText(p);
    expect(text).toBe('<i2><i1>Run</i1>!</i2> now');
    expect(markers).toEqual({ i1: 'EM', i2: 'STRONG' });
  });

  test('its own translation and status nodes are ignored', () => {
    const tr = el('span', '譯文');
    tr.className = 'tdm-tr';
    const st = el('span', 'Retry');
    st.className = 'tdm-st tdm-st-failed';
    expect(bridge.tdmTrSourceText(el('p', 'Hello.', tr, st)).text).toBe('Hello.');
  });

  test('line breaks: trimmed per line, at most one blank line', () => {
    const p = el('div', '  a  ', el('br'), el('br'), el('br'), el('br'), ' b ');
    expect(bridge.tdmTrSourceText(p).text).toBe('a\n\nb');
  });

  // The text is what the kept translations are found by, so it stays as it always was.
  test('AO3 writes a line end after each br: sent as before, but told apart from a blank line', () => {
    const p = el('p', '\n', 'a', el('br'), '\nb', el('br'), '\n', el('br'), '\n c\nd', el('br'));
    expect(bridge.tdmTrSourceText(p)).toEqual({
      text: 'a\n\nb\n\nc\nd', markers: {}, breaks: [1, 2, 1], plainBreaks: [1, 2, 1],
    });
  });

  test('Han share ignores markers and entities', () => {
    expect(bridge.tdmTrHanShare('<i1>他說</i1> ok')).toBeCloseTo(0.5);
    expect(bridge.tdmTrHanShare('Hello &amp; bye')).toBe(0);
    expect(bridge.tdmTrHanShare('***')).toBe(0);
  });

  test('Han share counts every Han character as one letter, the rare ones and 々 too', () => {
    expect(bridge.tdmTrHanShare('𠮷野家，佐々木。')).toBe(1);
    expect(bridge.tdmTrHanShare('𠮷野 ок ñà')).toBeCloseTo(2 / 6);
    expect(bridge.tdmTrHanShare('カタ 한국 漢字')).toBeCloseTo(2 / 6);
  });
});

describe('building a translation', () => {
  test('markers the source had become fresh elements; line breaks become br', () => {
    const span = bridge.tdmTrBuild(doc, '她<i1>沒有</i1>回頭\n&lt;b&gt; &amp;', { i1: 'EM' });
    expect(html(span)).toBe('<span class="tdm-tr">她<em>沒有</em>回頭<br>&lt;b&gt; &amp;</span>');
  });

  test('markup in a reply stays text: unknown markers, raw tags, mismatched closes', () => {
    const span = bridge.tdmTrBuild(
      doc,
      '<i9>x</i9><script>alert(1)</script><img src=x onerror=alert(1)></i1><i1>ok',
      { i1: 'STRONG' },
    );
    expect(html(span)).toBe(
      '<span class="tdm-tr">x&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;<strong>ok</strong></span>',
    );
    const tags = [];
    (function walk(n) {
      if (n.nodeType === 1) tags.push(n.tagName);
      n.childNodes.forEach(walk);
    })(span);
    expect(tags).toEqual(['SPAN', 'STRONG']);
  });

  test('a marker naming a non-inline tag is not created', () => {
    expect(html(bridge.tdmTrBuild(doc, '<i1>x</i1>', { i1: 'SCRIPT' }))).toBe('<span class="tdm-tr">x</span>');
  });

  test('a line break is not drawn as a blank line, and a blank line stays one', () => {
    const drawn = (text, breaks) => html(bridge.tdmTrBuild(doc, text, { i1: 'EM' }, breaks)).slice(21, -7);
    expect(drawn('一\n\n<i1>二</i1>\n \n三\n四', [1, 2, 2])).toBe('一<br><em>二</em><br> <br>三<br>四');
    const paragraphs = [el('p', 'One.')];
    pageOf(paragraphs, [1])({ cmd: 'apply', items: [{ seg: 0, text: '一\n\n二' }] });
    expect(html(paragraphs[0])).toContain('一<br>二');
    pageOf(paragraphs, [1, 1], [2])({ cmd: 'apply', items: [{ seg: 0, text: '一\n\n二' }] });
    expect(html(paragraphs[0])).toContain('一<br><br>二');
    // Another number of lines than the original: only sure where the original has no blank line.
    expect(drawn('一\n\n二', [1, 1])).toBe('一<br>二');
    expect(drawn('一\n\n二', [1, 2])).toBe('一<br><br>二');
  });

  test.each([
    ['before the end of bold text', () => el('p', el('strong', 'Summary:', el('br')), el('br'), '\nText')],
    ['after the start of italics', () => el('p', 'Summary:', el('br'), '\n', el('em', el('br'), '\nText'))],
  ])('a blank line %s stays one, wherever the reply has its markers', (_name, paragraph) => {
    const src = bridge.tdmTrSourceText(paragraph());
    const lines = reply => {
      const span = html(bridge.tdmTrBuild(doc, reply, src.markers, src.breaks, src.plainBreaks));
      return span.split('<br>').length - 1;
    };
    // As it was sent, without markers (machine translation), and with the lines outside of them.
    expect(lines(src.text)).toBe(2);
    expect(lines(src.text.replace(/<\/?i1>/g, ''))).toBe(2);
    expect(lines('<i1>一</i1>\n\n二')).toBe(2);
    // Only in another number of lines than either: as the reply has them.
    expect(lines('一\n\n二\n三\n四')).toBe(4);
  });

  // Sends commands to a page with these paragraphs, as after init.
  function pageOf(paragraphs, breaks, plainBreaks) {
    const win = { addEventListener() {}, scrollY: 0 };
    const { tdmTr } = new Function(
      'window',
      'document',
      `const TDM_CHAPTER_KEY = "1:2";\n${POSITION_SCRIPT_BODY}\n${TRANSLATION_SCRIPT_BODY}\nreturn { tdmTr };`,
    )(win, { ...doc, body: el('body'), addEventListener() {} });
    paragraphs.forEach((p, seg) => {
      tdmTr.segs[seg] = { el: p, markers: {}, breaks, plainBreaks, tr: null, st: null, orig: null };
    });
    return c => win.tdmTrCommand({ key: '1:2', ...c });
  }

  test('a new one takes the place of the one that is there, and the others that come with it show too', () => {
    const paragraphs = [el('p', 'One.'), el('p', 'Two.')];
    const send = pageOf(paragraphs);
    send({ cmd: 'apply', items: [{ seg: 0, text: '一。' }] });
    send({ cmd: 'state', items: [{ seg: 0, state: 'waiting' }, { seg: 1, state: 'waiting' }] });
    send({ cmd: 'apply', items: [{ seg: 0, text: '壹。' }, { seg: 1, text: '貳。' }] });
    expect(paragraphs.map(html)).toEqual([
      '<p class="tdm-has-tr">One.<span class="tdm-tr">壹。</span></p>',
      '<p class="tdm-has-tr">Two.<span class="tdm-tr">貳。</span></p>',
    ]);
  });

  // It has neither pictures nor links.
  test('alone it leaves the original of a paragraph with a picture or a link, until the reader hides that', () => {
    const link = el('a', 'here');
    link.setAttribute('href', '/works/7');
    const paragraphs = [el('p', el('a', 'One.')), el('p', 'Next part ', el('em', link)), el('p', el('img'), 'Art')];
    const send = pageOf(paragraphs);
    const texts = () => paragraphs.map(p => p.childNodes.map(c => c.textContent));
    send({ cmd: 'mode', mode: 'translation' });
    send({ cmd: 'apply', items: [{ seg: 0, text: '一。' }, { seg: 1, text: '下一篇' }, { seg: 2, text: '圖' }] });
    const alone = [['一。'], ['Next part ', 'here', '下一篇'], ['', 'Art', '圖']];
    expect(texts()).toEqual(alone);
    send({ cmd: 'toggleOriginal', seg: 2 });
    expect(texts()).toEqual([alone[0], alone[1], ['圖']]);
    send({ cmd: 'toggleOriginal', seg: 2 });
    expect(texts()).toEqual(alone);
    send({ cmd: 'mode', mode: 'bilingual' });
    send({ cmd: 'mode', mode: 'translation' });
    expect(texts()).toEqual(alone);
  });
});

describe('credit line (labels.attribution)', () => {
  // body > #workskin > p, with getElementById over the tree.
  function page() {
    const body = el('body');
    currentBody = body;
    const skin = el('div', el('p', 'Hello.'));
    skin.id = 'workskin';
    body.appendChild(skin);
    const find = (n, id) => {
      if (n.id === id) return n;
      for (const c of n.childNodes) {
        const hit = find(c, id);
        if (hit) return hit;
      }
      return null;
    };
    return { ...doc, body, skin, getElementById: id => find(body, id) };
  }

  test('made above #workskin, outside the block root, only when asked to create', () => {
    const d = page();
    bridge.tdmTrAttribution(d, 'Translated by Google', false);
    expect(d.getElementById('tdm-tr-attr')).toBeNull();
    bridge.tdmTrAttribution(d, 'Translated by Google', true);
    const line = d.getElementById('tdm-tr-attr');
    expect(d.body.childNodes).toEqual([line, d.skin]);
    expect(line.className).toBe('tdm-attr');
    expect(line.textContent).toBe('Translated by Google');
  });

  test('updated in place, never duplicated; removed when the text is empty', () => {
    const d = page();
    bridge.tdmTrAttribution(d, 'Translated by Google', true);
    bridge.tdmTrAttribution(d, '由 Google 翻译', true);
    bridge.tdmTrAttribution(d, '由 Google 翻译', false);
    expect(d.body.childNodes).toHaveLength(2);
    expect(d.getElementById('tdm-tr-attr').textContent).toBe('由 Google 翻译');
    bridge.tdmTrAttribution(d, '', true);
    expect(d.getElementById('tdm-tr-attr')).toBeNull();
    expect(d.body.childNodes).toEqual([d.skin]);
  });

  test('the text is set as text, never parsed as markup', () => {
    const d = page();
    bridge.tdmTrAttribution(d, '<img src=x onerror=alert(1)>', true);
    const line = d.getElementById('tdm-tr-attr');
    expect(line.childNodes).toHaveLength(1);
    expect(line.childNodes[0].nodeType).toBe(3);
  });
});

describe('credit line follows each apply (apply.credit)', () => {
  // The whole bridge on a page with one paragraph as segment 0, as after init.
  function live() {
    const body = el('body');
    currentBody = body;
    const p = el('p', 'Hello.');
    const skin = el('div', p);
    skin.id = 'workskin';
    body.appendChild(skin);
    const find = (n, id) => {
      if (n.id === id) return n;
      for (const c of n.childNodes) {
        const hit = find(c, id);
        if (hit) return hit;
      }
      return null;
    };
    const page = { ...doc, body, addEventListener() {}, getElementById: id => find(body, id) };
    const win = { addEventListener() {}, scrollY: 0 };
    const { tdmTr } = new Function(
      'window',
      'document',
      `const TDM_CHAPTER_KEY = "1:2";\n${POSITION_SCRIPT_BODY}\n${TRANSLATION_SCRIPT_BODY}\nreturn { tdmTr };`,
    )(win, page);
    tdmTr.inited = true;
    tdmTr.segs[0] = { el: p, markers: {}, tr: null, st: null, orig: null };
    tdmTr.labels.attribution = 'Translated by Google';
    const line = () => page.getElementById('tdm-tr-attr');
    return { body, skin, line, send: c => win.tdmTrCommand({ key: '1:2', cmd: 'apply', ...c }) };
  }

  test('shown while the translations on the page need it, removed when they no longer do', () => {
    const page = live();
    page.send({ items: [{ seg: 0, text: '你好。' }], credit: true });
    expect(page.line().textContent).toBe('Translated by Google');
    expect(page.body.childNodes).toEqual([page.line(), page.skin]);
    // Another provider's translation replaced the credited one.
    page.send({ items: [{ seg: 0, text: '您好。' }], credit: false });
    expect(page.line()).toBeNull();
  });

  test('a sender that never sets credit (the whole-work host) shows none; an apply that applies nothing changes nothing', () => {
    const page = live();
    page.send({ items: [{ seg: 0, text: '你好。' }] });
    expect(page.line()).toBeNull();
    page.send({ items: [{ seg: 0, text: '你好。' }], credit: true });
    page.send({ items: [{ seg: 9, text: '無' }], credit: false });
    expect(page.line()).not.toBeNull();
  });
});

// The page hides them, and AO3 has them outside of .userstuff, which holds what the author wrote.
test("AO3's own headings of the work and the chapter are not sent, text that the author gave such a class is", () => {
  const as = (className, node) => Object.assign(node, { className });
  const userstuff = as('userstuff module', el('div',
    as('landmark heading', el('h3', 'Chapter Text')),
    as('title', el('h2', 'A letter')),
    as('byline', el('div', el('p', 'Signed'))),
    el('p', 'Text', el('br'), '\nof it'),
    el('pre', 'Code'),
  ));
  const skin = el('div',
    as('preface group', el('div', as('title heading', el('h2', 'The Work')), as('byline heading', el('h3', 'someone')))),
    as('preface group', el('div', as('title', el('h3', 'Chapter 1')), as('notes module', el('div', as('userstuff', el('blockquote', el('p', 'A note'))))))),
    userstuff,
  );
  const blocks = [];
  const walk = (node, parents) => {
    const matches = list => list.split(', ').some(one => (one[0] === '.' ? node.classList.contains(one.slice(1)) : one.toUpperCase() === node.tagName));
    node.closest = list => (matches(list) ? node : parents[0]?.closest(list) ?? null);
    if (/^(P|PRE|H\d)$/.test(node.tagName)) blocks.push(node);
    node.childNodes.filter(child => child.nodeType === 1).forEach(child => walk(child, [node, ...parents]));
  };
  walk(skin, []);
  const { tdmTrCollect: collect, tdmTr } = new Function(
    'window',
    'document',
    `const TDM_CHAPTER_KEY = "1:2";\n${POSITION_SCRIPT_BODY}\n${TRANSLATION_SCRIPT_BODY}\nreturn { tdmTrCollect, tdmTr };`,
  )({ addEventListener() {} }, { addEventListener() {}, getElementById: () => ({ querySelectorAll: () => blocks }) });
  expect(collect()).toEqual([
    { seg: 3, text: 'A note', kind: 'notes' },
    { seg: 5, text: 'A letter', kind: 'title' },
    { seg: 6, text: 'Signed', kind: 'body' },
    { seg: 7, text: 'Text\n\nof it', kind: 'body' },
  ]);
  expect(tdmTr.segs[7]).toMatchObject({ breaks: [1], plainBreaks: [1] });
});

test('a divider is no text to translate, whatever it is set in; a word in italics is', () => {
  const blocks = [
    el('p', el('em', '***')),
    el('p', el('strong', el('em', '~ & ~'))),
    el('p', '&'),
    el('p', '<3 <3 <3'),
    el('p', el('em', 'No.')),
    el('p', 'R&D'),
  ];
  for (const block of blocks) block.closest = () => null;
  const { tdmTrCollect: collect } = new Function(
    'window',
    'document',
    `const TDM_CHAPTER_KEY = "1:2";\n${POSITION_SCRIPT_BODY}\n${TRANSLATION_SCRIPT_BODY}\nreturn { tdmTrCollect };`,
  )({ addEventListener() {} }, { addEventListener() {}, getElementById: () => ({ querySelectorAll: () => blocks }) });
  expect(collect()).toEqual([
    { seg: 4, text: '<i1>No.</i1>', kind: 'body' },
    { seg: 5, text: 'R&amp;D', kind: 'body' },
  ]);
});

describe('command delivery', () => {
  test('is a JSON literal call, with line separators escaped', () => {
    const js = translationCommandJs({ key: '1:2', cmd: 'apply', items: [{ seg: 0, text: 'a b</script>' }] });
    expect(js).toBe(
      'if (window.tdmTrCommand) { window.tdmTrCommand({"key":"1:2","cmd":"apply","items":[{"seg":0,"text":"a\\u2028b</script>"}]}); } true;',
    );
    let got = null;
    new Function('window', js)({ tdmTrCommand: c => (got = c) });
    expect(got.items[0].text).toBe('a b</script>');
  });
});
