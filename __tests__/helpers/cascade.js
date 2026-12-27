// What CSS comes to on a page, for properties that are inherited: enough of a browser to try the reader's rules on
// the HTML of a chapter.
import { selectAll, selectOne } from 'css-select';
import { parse } from 'css-what';
import { parseDocument } from 'htmlparser2';

const add = (a, b) => a.map((n, i) => n + b[i]);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const weigh = selector => selector.map(weighPart).reduce(add, [0, 0, 0]);
function weighPart({ type, name, action, data }) {
  if (type === 'attribute') return name === 'id' && action === 'equals' ? [1, 0, 0] : [0, 1, 0];
  if (type === 'tag') return [0, 0, 1];
  if (type !== 'pseudo' || name === 'where') return [0, 0, 0];
  return Array.isArray(data) ? data.map(weigh).sort(compare).at(-1) : [0, 1, 0];
}

/**
 * A function that tells the value of a property on the first element that a selector finds. `old`: as web views from
 * before 2021 have it, which drop a rule whose selector they do not know.
 */
export function cascade(html, css, { old = false } = {}) {
  const page = parseDocument(`<html><body>${html}</body></html>`);
  const given = new Map();
  for (const [, selectors, declarations] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (old && selectors.includes(':where(')) continue;
    const values = declarations.split(';').map(line => line.split(/:(.*)/s).map(part => part.trim())).filter(([name]) => name);
    for (const selector of parse(selectors.trim())) {
      const weight = weigh(selector);
      for (const element of selectAll([selector], page)) {
        const own = given.get(element) ?? {};
        given.set(element, own);
        for (const [name, value] of values) {
          // Of two as strong the later one wins.
          if (!own[name] || compare(weight, own[name].weight) >= 0) own[name] = { value, weight };
        }
      }
    }
  }
  return (selector, name) => {
    let element = selectOne(selector, page);
    if (!element) throw new Error(`No ${selector} in the page`);
    while (element && !given.get(element)?.[name]) element = element.parent;
    return element ? given.get(element)[name].value : undefined;
  };
}
