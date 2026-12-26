// The mouse of a Mac in the reader's page.
//
// 1. While the pointer has not moved since a page came up under it, the web view tells the
//    page of each click twice: as a touch, which makes a click where the pointer is, and as a
//    click of the mouse. The button of that one goes down at no place, only at negative
//    coordinates. The reader's bars would open and close at once, so the click after such a
//    press is dropped. This has to run before the page's other scripts, or they would see that
//    click first.
// 2. The second button opens the menu of a paragraph, which touch has by holding it
//    (translationScript.js). A link and selected text have the system's own menu.
export const macClickScript = `
  (function () {
    let placeless = false;
    document.addEventListener('mousedown', function (e) {
      placeless = e.clientX < 0 && e.clientY < 0;
    }, true);
    document.addEventListener('click', function (e) {
      if (!placeless) return;
      placeless = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    document.addEventListener('contextmenu', function (e) {
      if (e.target.closest('a[href]') || String(window.getSelection())) return;
      const block = tdmTr.inited && e.target.closest('[data-seg]');
      if (block) tdmTrPost({ type: 'tr:longpress', seg: Number(block.getAttribute('data-seg')) });
      // The system's menu is about selected text: of no use where none can be selected.
      if (block || getComputedStyle(document.body).webkitUserSelect === 'none') e.preventDefault();
    }, true);
  })();
`;
