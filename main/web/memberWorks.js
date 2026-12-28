import AsyncStorage from '@react-native-async-storage/async-storage';
import { looksSignedIn } from './account/staleLogin';

// The works that AO3 shows to logged-in readers only, as far as the app's background requests have come across them:
// requestManager.js asks for these with the reader's session at once, for all others without it. Their ids, the
// latest last. It is no more than a note, so a storage that fails only costs a request.
const MEMBERS = 'MemberWorks';
// The same for works in a collection that is not revealed yet. Of these AO3 shows the reader no more than a guest, so the
// request without the session is enough.
const UNREVEALED = 'UnrevealedWorks';
const MAX_WORKS = 1000;

async function load(key) {
  try {
    const list = JSON.parse(await AsyncStorage.getItem(key));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function note(key, workId, belongs) {
  const id = String(workId);
  const list = await load(key);
  if (list.includes(id) === belongs) return;
  const next = belongs ? [...list, id].slice(-MAX_WORKS) : list.filter(one => one !== id);
  await AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => {});
}

export const isForMembers = async workId => (await load(MEMBERS)).includes(String(workId));

// The page that a guest is led to. The small form on every page of a guest has another id.
const LOGIN_PAGE = /<div id="loginform"/;
const WORK = /<div id="workskin"/;
const LOCK = /<h2 class="title heading">\s*<img[^>]*\blockblue\.png/;
// In place of a work that is not revealed yet. Those who may see it all the same have the work below.
const NOT_REVEALED = /<p class="notice">\s*This work is part of an ongoing challenge and will be revealed soon!/;

/** Learns from a page that came for a work who may read it. The index of its chapters does not say. */
export async function noteReadersOf(workId, html) {
  const isWork = WORK.test(html);
  const forMembers = LOGIN_PAGE.test(html) || (isWork ? LOCK.test(html) : null);
  if (forMembers !== null) await note(MEMBERS, workId, forMembers);
  if (isWork) await note(UNREVEALED, workId, false);
  else if (looksSignedIn(html) && NOT_REVEALED.test(html)) await note(UNREVEALED, workId, true);
}

/**
 * Whether a guest's page says that the work is not revealed yet, as the reader's own did. No other page counts: from the
 * index of such a work AO3 leads a guest to its front page, but from that of a work for members, too.
 */
export const staysHidden = async (workId, html) =>
  NOT_REVEALED.test(html) && (await load(UNREVEALED)).includes(String(workId));

export const forgetUnrevealed = () => AsyncStorage.removeItem(UNREVEALED).catch(() => {});
