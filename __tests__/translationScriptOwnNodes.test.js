/* eslint-disable no-new-func -- the bridge is a source string; the tests load it as the WebView would */
import { POSITION_SCRIPT_BODY } from '../main/reader/positionScript';
import { TRANSLATION_SCRIPT_BODY } from '../main/reader/translationScript';

// The bridge finds the style and credit line it made by reference, not by id, so
// chapter HTML that carries the same ids cannot stand in for them.

class Node {
  constructor(tagName, id) {
    this.tagName = tagName;
    this.id = id || '';
    this.className = '';
    this.childNodes = [];
    this.parentNode = null;
    this.text = '';
  }
  appendChild(c) {
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  insertBefore(c, ref) {
    c.parentNode = this;
    this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, c);
    return c;
  }
  remove() {
    if (!this.parentNode) return;
    const list = this.parentNode.childNodes;
    list.splice(list.indexOf(this), 1);
    this.parentNode = null;
  }
  get firstChild() {
    return this.childNodes[0] || null;
  }
  // In the document: its chain of parents reaches <head> or <body>.
  get isConnected() {
    for (let n = this; n; n = n.parentNode) if (n.tagName === 'BODY' || n.tagName === 'HEAD') return true;
    return false;
  }
  get textContent() {
    return this.text;
  }
  set textContent(t) {
    this.text = t;
  }
}

function page() {
  const head = new Node('HEAD');
  const body = new Node('BODY');
  const skin = body.appendChild(new Node('DIV', 'workskin'));
  // Chapter content claiming the bridge's ids.
  const fakeAttr = skin.appendChild(new Node('SPAN', 'tdm-tr-attr'));
  fakeAttr.textContent = 'chapter text';
  const fakeStyle = skin.appendChild(new Node('DIV', 'tdm-tr-style'));
  const find = (n, id) => {
    if (n.id === id) return n;
    for (const c of n.childNodes) {
      const hit = find(c, id);
      if (hit) return hit;
    }
    return null;
  };
  const doc = {
    head,
    body,
    createElement: tag => new Node(tag.toUpperCase()),
    getElementById: id => find(body, id),
    addEventListener() {},
  };
  const bridge = new Function(
    'window',
    'document',
    `const TDM_CHAPTER_KEY = "1:2";\n${POSITION_SCRIPT_BODY}\n${TRANSLATION_SCRIPT_BODY}\n` +
      'return { tdmTr, tdmTrAttribution, tdmTrInstallStyle };',
  )({ addEventListener() {} }, doc);
  return { doc, head, body, skin, fakeAttr, fakeStyle, bridge };
}

describe('nodes the bridge made', () => {
  test('its stylesheet is installed even when content has the id, and only once', () => {
    const p = page();
    p.bridge.tdmTrInstallStyle();
    p.bridge.tdmTrInstallStyle();
    expect(p.head.childNodes).toHaveLength(1);
    expect(p.head.childNodes[0].tagName).toBe('STYLE');
    expect(p.fakeStyle.parentNode).toBe(p.skin);
  });

  test('its credit line is made above #workskin; content with the id is never written or removed', () => {
    const p = page();
    p.bridge.tdmTrAttribution(p.doc, 'Translated by Google', true);
    const line = p.bridge.tdmTr.attrEl;
    expect(line).not.toBe(p.fakeAttr);
    expect(p.body.childNodes).toEqual([line, p.skin]);
    expect(line.textContent).toBe('Translated by Google');
    expect(p.fakeAttr.textContent).toBe('chapter text');

    p.bridge.tdmTrAttribution(p.doc, '', false);
    expect(p.body.childNodes).toEqual([p.skin]);
    expect(p.fakeAttr.parentNode).toBe(p.skin);
    expect(p.fakeAttr.textContent).toBe('chapter text');
    expect(p.bridge.tdmTr.attrEl).toBeNull();
  });

  test('content with the id earlier in the page does not hide the line it made', () => {
    const p = page();
    const early = new Node('P', 'tdm-tr-attr');
    p.body.insertBefore(early, p.body.firstChild);
    p.bridge.tdmTrAttribution(p.doc, 'Translated by Google', true);
    const line = p.bridge.tdmTr.attrEl;
    p.bridge.tdmTrAttribution(p.doc, 'Translated by DeepL', true);
    expect(p.bridge.tdmTr.attrEl).toBe(line);
    expect(p.body.childNodes).toEqual([early, line, p.skin]);
    expect(line.textContent).toBe('Translated by DeepL');
    p.bridge.tdmTrAttribution(p.doc, '', false);
    expect(p.body.childNodes).toEqual([early, p.skin]);
  });

  test('with no line of its own, an update without create leaves content alone', () => {
    const p = page();
    p.bridge.tdmTrAttribution(p.doc, 'Translated by Google', false);
    expect(p.fakeAttr.textContent).toBe('chapter text');
    expect(p.body.childNodes).toEqual([p.skin]);
  });
});
