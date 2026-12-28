import AsyncStorage from '@react-native-async-storage/async-storage';
import { looksSignedIn } from '../account/staleLogin';

// Whether the reader's account on AO3 hides creators' styles ("Hide work skins"), as far as the pages that the reader
// has opened said so. A guest is given the style of a work: what the app asks for as one has to leave it out then. It
// is no more than a note, so a storage that fails only costs that.
const STORAGE_KEY = 'HidesCreatorStyles';

export const hidesCreatorStyles = async () =>
  (await AsyncStorage.getItem(STORAGE_KEY).catch(() => null)) === 'true';

// Only a work with a style has this link: "Show" where the account hides it, "Hide" where it does not.
const STYLE_LINK = /<li class="style">\s*<a\b[^>]*>\s*(Show|Hide) Creator/;

/** Learns it from a page that the reader has opened. */
export async function noteCreatorStyles(html) {
  if (!looksSignedIn(html)) return;
  // The link is above the work. What comes from there on, the author wrote.
  const link = STYLE_LINK.exec(html.slice(0, Math.max(0, html.indexOf('<div id="workskin"'))));
  if (!link) return;
  const hides = link[1] === 'Show';
  if (hides === (await hidesCreatorStyles())) return;
  await AsyncStorage.setItem(STORAGE_KEY, String(hides)).catch(() => {});
}
