import { Platform } from 'react-native';

/**
 * On an iPad, also while its window is narrow. Phones and Android keep their layout:
 * everything here is null for them, and a null in a style array changes nothing.
 */
export const IS_TABLET = Platform.OS === 'ios' && Platform.isPad === true;

const centred = maxWidth => (IS_TABLET ? { width: '100%', maxWidth, alignSelf: 'center' } : null);

// The content of a page: lists, forms and text. For the `contentContainerStyle` of a
// scrolling page; ios/CO3/TabletScrollViews.m makes the margins beside it scroll too.
export const TEXT_COLUMN = 760;
export const column = centred(TEXT_COLUMN);

// A panel that comes from the bottom edge.
export const bottomSheet = centred(560);

// The longest line of a chapter, in the reader's own text size: about 40 Chinese
// characters or 85 Latin letters.
export const READER_LINE = '40em';

// An iPad's web view asks for desktop pages by default: it then calls itself a Mac, unlike
// the app's own requests (web/userAgent.js), and may shrink a page to fit the window.
export const WEB_CONTENT_MODE = IS_TABLET ? 'mobile' : undefined;
