import { Dimensions, Platform } from 'react-native';

// Android has no word for a tablet, only this limit: the smallest width of its own layouts
// for tablets, in dp.
const SMALLEST_SIDE = 600;

/**
 * Whether an Android device is a tablet, by its whole screen and not by the window: one that
 * starts in half of the screen is one too, and a phone held sideways is not. Rounded as
 * Android rounds the smallest width of a screen.
 */
export const isAndroidTablet = ({ width, height }) => Math.round(Math.min(width, height)) >= SMALLEST_SIDE;

/** On an iPad, also while its window is narrow. For what only iPadOS has. */
export const IS_IPAD = Platform.OS === 'ios' && Platform.isPad === true;

/** In the Mac app, which is the iPad's in a window: there IS_IPAD is true as well. */
export const IS_MAC = Platform.OS === 'ios' && Platform.isMacCatalyst === true;

/** On an Android tablet, as the screen was when the app started. For what only Android has. */
export const IS_ANDROID_TABLET = Platform.OS === 'android' && isAndroidTablet(Dimensions.get('screen'));

/**
 * On an iPad or an Android tablet, also while its window is narrow. Phones keep their layout:
 * everything here is null for them, and a null in a style array changes nothing.
 */
export const IS_TABLET = IS_IPAD || IS_ANDROID_TABLET;

const centred = maxWidth => (IS_TABLET ? { width: '100%', maxWidth, alignSelf: 'center' } : null);

// The content of a page: lists, forms and text. For the `contentContainerStyle` of a
// scrolling page; ios/CO3/TabletScrollViews.m makes the margins beside it scroll too.
export const TEXT_COLUMN = 760;
export const column = centred(TEXT_COLUMN);

// A panel that comes from the bottom edge.
export const bottomSheet = centred(560);

// The longest line of a chapter, in the reader's own text size, for each width of the margins.
// The normal one is about 40 Chinese characters or 85 Latin letters.
const READER_LINES = { narrow: 46, normal: 40, wide: 34 };

/**
 * That line at a text size of the system. Android enlarges the letters of the page by it but
 * not what `em` stands for; an iPad does not enlarge the page.
 */
export const readerLine = (textScale, margin = 'normal') =>
  `${+(READER_LINES[margin] * (IS_ANDROID_TABLET ? textScale : 1)).toFixed(2)}em`;

// An iPad's web view asks for desktop pages by default: it then calls itself a Mac, unlike
// the app's own requests (web/userAgent.js), and may shrink a page to fit the window.
export const WEB_CONTENT_MODE = IS_IPAD ? 'mobile' : undefined;
