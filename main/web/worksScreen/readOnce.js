/**
 * `read`, which does not read the page of last time again: a page for a guest is read first to see whether it will
 * do (requestManager.js) and then for what it says.
 */
export function readOnce(read) {
  let page;
  let said;
  return html => {
    if (html !== page) {
      said = read(html);
      page = html;
    }
    return said;
  };
}
