const GAP = 8;
const MARGIN = 12;

const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

/**
 * Where a popover goes: next to `anchor` (its place in the window), wholly inside the
 * window. `side` 'right' stands beside the anchor; 'below' hangs under it with the right
 * edges in line, or stands above it where there is more room; 'start' does the same with
 * the left edges in line, for a menu at a touched point. `maxHeight` is for content that
 * has to scroll there. An anchor that has left the window counts as at its edge.
 */
export const placePopover = ({ anchor, size, window, insets = {}, side = 'below' }) => {
  const area = {
    left: MARGIN + (insets.left ?? 0),
    top: MARGIN + (insets.top ?? 0),
    right: window.width - MARGIN - (insets.right ?? 0),
    bottom: window.height - MARGIN - (insets.bottom ?? 0),
  };
  const width = Math.min(size.width, area.right - area.left);
  const across = left => clamp(left, area.left, area.right - width);

  if (side === 'right') {
    const maxHeight = area.bottom - area.top;
    const height = Math.min(size.height, maxHeight);
    return {
      left: across(anchor.x + anchor.width + GAP),
      top: clamp(anchor.y, area.top, area.bottom - height),
      width,
      maxHeight,
    };
  }

  const left = across(side === 'start' ? anchor.x : anchor.x + anchor.width - width);
  const from = clamp(anchor.y, area.top, area.bottom);
  const to = clamp(anchor.y + anchor.height, area.top, area.bottom);
  const below = area.bottom - (to + GAP);
  const above = from - GAP - area.top;
  if (size.height <= below || below >= above) {
    const maxHeight = Math.max(0, below);
    return { left, top: to + GAP, width, maxHeight };
  }
  return { left, top: from - GAP - Math.min(size.height, above), width, maxHeight: above };
};
