import { bottomSheet, column, IS_TABLET } from '../utils/tablet';

// Narrower than other pages: the language cards are squares of half the width.
// All of these are null on phones and Android.
const maxWidth = bottomSheet?.maxWidth;
const PAGE_PADDING = 32;
const contentWidth = maxWidth - 2 * PAGE_PADDING;

export const onboardColumn = column && { ...column, maxWidth };

// The buttons under the page line up with it.
export const singleButton = column && { ...column, maxWidth: contentWidth };
export const buttonRow = IS_TABLET ? { justifyContent: 'center' } : null;
// Beside the back button (52) and the gap (12).
export const buttonInRow = IS_TABLET ? { maxWidth: contentWidth - 52 - 12 } : null;
