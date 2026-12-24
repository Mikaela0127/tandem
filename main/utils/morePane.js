// "More" on a tablet: the list at the left, and the chosen page beside it where there is room.
import { createContext } from 'react';
import { TEXT_COLUMN } from './tablet';

const LIST = 260;
const WIDE_LIST = 320;
// A page of settings is never narrower than on a phone.
const PAGE = 400;

/** The width of the list beside a page, or 0 where one has to cover the other. */
export const moreListWidth = (width, textScale = 1) => {
  const scale = Math.max(1, textScale);
  if (width < (LIST + PAGE) * scale) return 0;
  return Math.round(Math.min(WIDE_LIST * Math.min(scale, 1.4), Math.max(LIST * scale, width * 0.3)));
};

/** True for the page that the list beside it has opened: it has nowhere to go back to. */
export const BesideList = createContext(false);

/**
 * How far the title of a page moves to stand over its content where there is no arrow
 * before it. `header`: the padding of the header, `gap`: what the title keeps from the
 * arrow, `content`: the padding inside the column of the page, `outside`: the one around
 * it. `wide`: the page has the whole width.
 */
export const titleShift = (width, { header = 20, gap = 16, content = 16, outside = 0, wide = false } = {}) => {
  const margin = wide ? 0 : Math.max(0, (width - 2 * outside - TEXT_COLUMN) / 2);
  return Math.round(outside + margin + content - header - gap);
};

/** The navigation state with `page` as the only one over the list. */
export const withPage = (state, page) => ({
  ...state,
  routes: [state.routes[0], page],
  index: 1,
});
