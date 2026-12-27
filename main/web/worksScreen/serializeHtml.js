// Serialises a node tree from react-native-html-parser back to HTML for the reader
// WebView. The parser decodes entities in text and attribute values, so everything
// is escaped again here; otherwise story text such as "&lt;script&gt;" would become
// live markup in the WebView, which runs JavaScript.
//
// Only elements and attributes that AO3 itself allows in works (plus the structure
// AO3 wraps around them: headings, notes, landmarks) are written. Anything else is
// unwrapped: its text and allowed children are kept, the element is not. Work-skin
// CSS is collected separately by fetchChapter.js, so <style> elements are dropped.
//
// `named`: the classes that this CSS names. An element with one of them is marked, for
// the reader's text settings to leave alone. Here and not in the finished HTML, where a
// value or a text can look like an attribute.
export const OWN_LOOK = 'data-tdm-own';

const ALLOWED_ELEMENTS = new Set([
  'a', 'abbr', 'acronym', 'address', 'b', 'big', 'blockquote', 'br', 'caption',
  'center', 'cite', 'code', 'col', 'colgroup', 'dd', 'del', 'details', 'dfn', 'div',
  'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr',
  'i', 'img', 'ins', 'kbd', 'li', 'ol', 'p', 'pre', 'q', 'rp', 'rt', 'ruby', 's',
  'samp', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'tt', 'u', 'ul', 'var',
  'article', 'aside', 'bdi', 'bdo', 'footer', 'header', 'main', 'mark', 'nav',
  'section', 'time', 'wbr',
]);

const VOID_ELEMENTS = new Set(['br', 'col', 'hr', 'img', 'wbr']);

// Embedded media become a plain link the reader can open.
const MEDIA_ELEMENTS = new Set(['iframe', 'audio', 'video']);

// Removed with everything inside them.
const DROPPED_ELEMENTS = new Set([
  'script', 'style', 'noscript', 'template', 'object', 'embed', 'applet', 'frame',
  'frameset', 'textarea', 'title', 'xmp', 'plaintext', 'noembed', 'noframes', 'svg',
  'math', 'head', 'meta', 'link', 'base', 'form', 'select', 'option', 'button',
]);

const ALLOWED_ATTRIBUTES = new Set([
  'abbr', 'align', 'alt', 'aria-hidden', 'aria-label', 'axis', 'cite', 'class',
  'colspan', 'datetime', 'dir', 'role',
  'headers', 'height', 'href', 'id', 'lang', 'name', 'open', 'reversed', 'rowspan',
  'scope', 'span', 'src', 'start', 'summary', 'title', 'type', 'valign', 'width',
]);

const URL_ATTRIBUTES = new Set(['href', 'src', 'cite']);

// The reader's own scripts find their nodes by "tdm-" ids and classes, so content may
// not use that prefix.
const RESERVED_PREFIX = /^tdm-/i;

const ATTRIBUTE_NAME = /^[a-z][a-z-]*$/i;
const TAG_NAME = /^[a-z][a-z0-9]*$/;

export function escapeText(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeAttribute(value) {
  return escapeText(value).replace(/"/g, '&quot;');
}

// CSS goes into a <style> element in the page head raw; only a closing tag could
// break out of it.
export function escapeStyleText(value) {
  return String(value).replace(/<\/(style)/gi, '<\\/$1');
}

// Relative URLs, fragments, http(s) and mailto. Everything else (javascript:, data:,
// file:, intent:, custom schemes) is refused.
export function isSafeUrl(value, { allowMailto = true } = {}) {
  if (value === null || value === undefined) return false;
  const compact = String(value).replace(/[\u0000- \u007f-\u009f]/g, '');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (!scheme) return true;
  const name = scheme[1].toLowerCase();
  return name === 'http' || name === 'https' || (allowMailto && name === 'mailto');
}

function serializeAttributes(tag, element, named) {
  let out = '';
  const attributes = element.attributes || [];
  for (let i = 0; i < attributes.length; i++) {
    const name = String(attributes[i].name);
    let value = attributes[i].value;
    if (!ATTRIBUTE_NAME.test(name)) continue;
    const lower = name.toLowerCase();
    if (!ALLOWED_ATTRIBUTES.has(lower)) continue;
    // As on AO3, name only on links: on an <img> (and other elements) it would shadow
    // document built-ins such as document.addEventListener, which the reader uses.
    if (lower === 'name' && tag !== 'a') continue;
    if ((lower === 'id' || lower === 'name') && RESERVED_PREFIX.test(String(value))) continue;
    if (URL_ATTRIBUTES.has(lower) && !isSafeUrl(value, { allowMailto: tag === 'a' })) continue;
    if (lower === 'class' && /(^|\s)tdm-/i.test(String(value))) {
      value = String(value)
        .split(/\s+/)
        .filter(c => c && !RESERVED_PREFIX.test(c))
        .join(' ');
      if (!value) continue;
    }
    out += ` ${lower}="${escapeAttribute(value)}"`;
    if (lower === 'class' && String(value).split(/\s+/).some(c => named?.has(c))) out += ` ${OWN_LOOK}=""`;
  }
  return out;
}

// The parser's getAttribute is case-sensitive; HTML attribute names are not.
function attributeValue(element, wanted) {
  const attributes = element.attributes || [];
  for (let i = 0; i < attributes.length; i++) {
    if (String(attributes[i].name).toLowerCase() === wanted) return attributes[i].value;
  }
  return null;
}

function mediaUrl(element) {
  let src = attributeValue(element, 'src');
  if (!src) {
    const children = element.childNodes || [];
    for (let i = 0; i < children.length && !src; i++) {
      const child = children[i];
      if (child.nodeType === 1 && String(child.tagName).toLowerCase() === 'source') {
        src = attributeValue(child, 'src');
      }
    }
  }
  if (!src) return null;
  let url = String(src).trim();
  if (/^\/\/[^/]/.test(url)) url = `https:${url}`;
  return /^https?:\/\/[^\s/]/i.test(url) && isSafeUrl(url, { allowMailto: false }) ? url : null;
}

function serializeMedia(element) {
  const url = mediaUrl(element);
  if (!url) return '';
  return `<span class="embedded-media"><a href="${escapeAttribute(url)}">${escapeText(url)}</a></span>`;
}

function serializeChildren(element, named) {
  let html = '';
  const children = element.childNodes || [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.nodeType === 3) {
      html += escapeText(child.nodeValue);
    } else if (child.nodeType === 1) {
      html += serializeElement(child, named);
    }
  }
  return html;
}

export function serializeElement(element, named) {
  if (!element) return null;
  const tag = String(element.tagName || '').toLowerCase();

  if (DROPPED_ELEMENTS.has(tag)) return '';

  if (MEDIA_ELEMENTS.has(tag)) return serializeMedia(element);

  if (!TAG_NAME.test(tag) || !ALLOWED_ELEMENTS.has(tag)) {
    return serializeChildren(element, named);
  }

  const open = `<${tag}${serializeAttributes(tag, element, named)}>`;
  if (VOID_ELEMENTS.has(tag)) return open;
  return `${open}${serializeChildren(element, named)}</${tag}>`;
}

// The parser takes "</colgroup>" for the end of a <col> that has none, and puts all that follows into the
// <col>, where nothing is written from. With a slash it is closed.
export function closeColumns(html) {
  return String(html).replace(/<col\b([^<>]*?)\/?>/gi, '<col$1/>');
}

// Re-sanitises chapter HTML stored on the device (downloads, imported backups), which
// may predate this serialiser or come from a file the reader imported. Idempotent.
export function sanitizeStoredHtml(html, named) {
  const { DOMParser } = require('react-native-html-parser');
  const doc = new DOMParser().parseFromString(
    `<html><body>${closeColumns(html || '')}</body></html>`,
    'text/html',
  );
  const body = doc.getElementsByTagName('body')[0];
  return body ? serializeChildren(body, named) : '';
}
