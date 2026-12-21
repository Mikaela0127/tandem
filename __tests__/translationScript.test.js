/* eslint-disable no-new-func -- the bridge is a source string; the tests load it as the WebView would */
import { POSITION_SCRIPT_BODY } from '../main/reader/positionScript';
import { TRANSLATION_SCRIPT_BODY, translationCommandJs } from '../main/reader/translationScript';

// A minimal DOM: enough for the bridge's pure helpers.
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
    return { contains: c => this.className.split(' ').includes(c) };
  }
  appendChild(c) {
    c.parent = this;
    this.childNodes.push(c);
    return c;
  }
}

const doc = {
  createElement: tag => new Node(1, tag.toUpperCase()),
  createTextNode: text => new Node(3, undefined, text),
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
    'return { tdmTrSourceText, tdmTrHanShare, tdmTrBuild };',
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

  test('Han share ignores markers and entities', () => {
    expect(bridge.tdmTrHanShare('<i1>他說</i1> ok')).toBeCloseTo(0.5);
    expect(bridge.tdmTrHanShare('Hello &amp; bye')).toBe(0);
    expect(bridge.tdmTrHanShare('***')).toBe(0);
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
