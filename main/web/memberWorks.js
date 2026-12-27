import AsyncStorage from '@react-native-async-storage/async-storage';

// The works that AO3 shows to logged-in readers only, as far as the app's background requests have come across them:
// requestManager.js asks for these with the reader's session at once, for all others without it. Their ids, the
// latest last. It is no more than a note, so a storage that fails only costs a request.
const STORAGE_KEY = 'MemberWorks';
const MAX_WORKS = 1000;

async function load() {
  try {
    const list = JSON.parse(await AsyncStorage.getItem(STORAGE_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export const isForMembers = async workId => (await load()).includes(String(workId));

// The page that a guest is led to. The small form on every page of a guest has another id.
const LOGIN_PAGE = /<div id="loginform"/;
const WORK = /<div id="workskin"/;
const LOCK = /<h2 class="title heading">\s*<img[^>]*\blockblue\.png/;

/** Learns from a page that came for a work who may read it. The index of its chapters does not say. */
export async function noteReadersOf(workId, html) {
  const forMembers = LOGIN_PAGE.test(html) || (WORK.test(html) ? LOCK.test(html) : null);
  if (forMembers === null) return;
  const id = String(workId);
  const list = await load();
  if (list.includes(id) === forMembers) return;
  const next = forMembers ? [...list, id].slice(-MAX_WORKS) : list.filter(one => one !== id);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
}
