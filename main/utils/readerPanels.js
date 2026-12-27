// The panels beside the text of the reader on a tablet: the chapters at the left; comments, the
// display or the translation's options at the right. A phone has the chapters alone, over the text.
import { useCallback, useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IS_TABLET } from './tablet';
import { useTextScale, useWindowWidth } from './windowSize';

const WIDTH = { left: 280, right: 360 };
// What the text keeps beside a panel.
const MIN_TEXT = 560;
// Over the text a panel leaves this much of it to tap on, or takes the whole window.
const MIN_REST = 56;

export const CLOSED = { left: null, right: null, last: null, over: null };

/**
 * Where the open panels stand in a window: 'beside' the text, 'over' it, or 'away' while
 * the window has no room (they come back with it). `state.left` and `state.right` name
 * what is open there, `last` the side opened last, `over` a side opened without room. A phone
 * has no room at any width: held sideways it is wide, but low.
 */
export const placePanels = (width, textScale, state, tablet = true) => {
  const scale = Math.min(1.4, Math.max(1, textScale));
  const size = { left: Math.round(WIDTH.left * scale), right: Math.round(WIDTH.right * scale) };
  const both = width - size.left - size.right >= MIN_TEXT;
  const fits = side => tablet && width - size[side] >= MIN_TEXT;
  const place = side => {
    const panel = { what: state[side], where: 'closed', width: size[side] };
    if (!panel.what) return panel;
    const other = side === 'left' ? 'right' : 'left';
    // One that lies over the text takes no room from this one.
    const alone = !state[other] || state.last === side || !fits(other);
    if (fits(side) && (both || alone)) return { ...panel, where: 'beside' };
    if (state.over !== side) return { ...panel, where: 'away' };
    return { ...panel, where: 'over', width: width - size[side] < MIN_REST ? width : size[side] };
  };
  return { left: place('left'), right: place('right') };
};

const shown = panel => panel.where === 'beside' || panel.where === 'over';

/** The state after the button of `what` at `side` was pressed: opened, or closed again. */
export const togglePanel = (width, textScale, state, side, what, tablet = true) => {
  const panel = placePanels(width, textScale, state, tablet)[side];
  if (panel.what === what && shown(panel)) return closePanel(state, side);
  const next = { ...state, [side]: what, last: side, over: null };
  return placePanels(width, textScale, next, tablet)[side].where === 'beside' ? next : { ...next, over: side };
};

export const closePanel = (state, side) => ({
  ...state,
  [side]: null,
  last: state.last === side ? null : state.last,
  over: state.over === side ? null : state.over,
});

export const useReaderPanels = () => {
  // The reader keeps clear of a camera at the left or right edge.
  const { left, right } = useSafeAreaInsets();
  const width = useWindowWidth() - left - right;
  const textScale = useTextScale();
  const [state, setState] = useState(CLOSED);
  const placed = placePanels(width, textScale, state, IS_TABLET);
  const toggle = useCallback(
    (side, what) => setState(current => togglePanel(width, textScale, current, side, what, IS_TABLET)),
    [width, textScale],
  );
  const close = useCallback(side => setState(current => closePanel(current, side)), []);
  // Opened over the text and then given room: from now on it goes and comes with the room.
  const settled = state.over && placed[state.over].where === 'beside';
  useEffect(() => {
    if (settled) setState(current => ({ ...current, over: null }));
  }, [settled]);
  return { ...placed, toggle, close };
};
