import { IS_ANDROID_TABLET, IS_TABLET, column } from './tablet';
import { useContentWidth } from './shell';
import { useTextScale } from './windowSize';

// The room between two cards and at the sides of a page of several columns.
export const CARD_GAP = 16;
export const PAGE_PADDING = 24;

// A card is never narrower than on a phone; larger text needs wider ones.
const MIN_CARD = 340;
// Two columns may take a little less: a mini held upright keeps them beside the icons.
const MIN_CARD_OF_TWO = 300;
// From here on a page has room for a second part beside the first.
const TWO_PARTS = 900;
// The details of a work need less: a mini held sideways has them beside the sidebar.
const WORK_PARTS = 870;
const FILTER_PANEL = 360;
const WORK_DETAILS = 0.46;
const DAY_RAIL = 204;

/**
 * How many cards fit side by side in `width`, and how wide each is then. One column
 * keeps the layout of a narrow window, where a card has no width of its own.
 */
export const cardColumns = (width, textScale = 1) => {
  const room = width - 2 * PAGE_PADDING;
  const fit = card => Math.floor((room + CARD_GAP) / (card * Math.max(1, textScale) + CARD_GAP));
  const columns = Math.max(fit(MIN_CARD), Math.min(2, fit(MIN_CARD_OF_TWO)));
  if (columns < 2) return { columns: 1, cardWidth: undefined };
  return { columns, cardWidth: (room - (columns - 1) * CARD_GAP) / columns };
};

// These cards wrap where the next one does not fit. Android's windows are not whole numbers
// wide, and a sum that is too large by a rounding would leave one card in a row.
const ROUNDING = IS_ANDROID_TABLET ? 0.1 : 0;

/**
 * A list by day: the width of the days at the left, or 0 where they stand above their
 * cards, and how wide each card is, or undefined where the cards are a single list.
 */
export const dayColumns = (width, textScale = 1) => {
  const { cardWidth } = cardColumns(width, textScale);
  if (!cardWidth) return { rail: 0, cardWidth: undefined };
  const wrapping = card => card - ROUNDING;
  const rail = Math.round(DAY_RAIL * Math.min(Math.max(1, textScale), 1.4));
  const beside = cardColumns(width - rail, textScale);
  return beside.cardWidth ? { rail, cardWidth: wrapping(beside.cardWidth) } : { rail: 0, cardWidth: wrapping(cardWidth) };
};

/** The width of the filters (right) and of a work's details (left), or 0 where there is no room beside. */
export const sideParts = (width, textScale = 1) => {
  const scale = Math.max(1, textScale);
  return {
    filterPanel: width < TWO_PARTS * scale ? 0 : Math.round(FILTER_PANEL * Math.min(scale, 1.4)),
    workDetails: width < WORK_PARTS * scale ? 0 : Math.round(width * WORK_DETAILS),
  };
};

const NARROW = { width: 0, columns: 1, cardWidth: undefined, filterPanel: 0, workDetails: 0 };

/** The layout of the page in the window as it is now. Phones always have the narrow one. */
export const useWideLayout = () => {
  const width = useContentWidth();
  const textScale = useTextScale();
  if (!IS_TABLET) return NARROW;
  return { width, ...cardColumns(width, textScale), ...sideParts(width, textScale) };
};

export const useDayColumns = () => {
  const width = useContentWidth();
  const textScale = useTextScale();
  return IS_TABLET ? dayColumns(width, textScale) : { rail: 0, cardWidth: undefined };
};

/**
 * The sides of a page: margins only where it has several columns, else a column of text width.
 * `beside`: the width of what stands beside it.
 */
export const usePageSides = (beside = 0) => {
  const width = useContentWidth() - beside;
  const textScale = useTextScale();
  return IS_TABLET && cardColumns(width, textScale).columns > 1 ? { paddingHorizontal: PAGE_PADDING } : column;
};
