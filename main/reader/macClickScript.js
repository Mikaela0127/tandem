// While the pointer has not moved since a page came up under it, a Mac's web view tells the
// page of each click twice: as a touch, which makes a click where the pointer is, and as a
// click of the mouse that has no place, only negative coordinates. The reader's bars would
// open and close at once, so the click without a place is dropped. This has to run before the
// page's other scripts, or they would see that click first.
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
  })();
`;
