import { Platform } from 'react-native';
import { looksSignedIn } from '../account/staleLogin';
import { noteReadersOf } from '../memberWorks';
import getUrl, { isLoggedIn } from '../requestManager';
import { readIndex } from './fetchChapters';

// The library update asks for the page of a work without the reader's session where it can (requestManager.js).
// Here is which page that is, whether it shows all of the work, and what it shows otherwise than the reader's own.

const WORKS = 'https://archiveofourown.org/works';
// What is stored for a work without an author's name (fetchWork.js).
const ANONYMOUS = 'Anonymous';

// The ids that AO3 gave the stored chapters. That of a work of one chapter has none (storage/chapterIds.js).
const ownIdsOf = ({ chapters }) => chapters.map(({ id }) => id).filter(id => id > 0);

/**
 * Whether a guest was shown all chapters, `ids`: as many as the work's page counts, and none of the stored ones is
 * missing. AO3 keeps pages for guests, each for itself, so one of them can be older than the reader's, or than another.
 */
export const areAll = (ids, posted, stored) => ids.length >= posted && ownIdsOf(stored).every(id => ids.includes(id));

const postedIn = ({ work }) => Number(work?.currentChapter) || 0;

/**
 * Whether the page of a check shows a chapter that is new although the work was saved while the check was under way:
 * more of them than there were `before` it and than there are `now`, and all of these. `page` as `read` gives it.
 */
export function bringsMore(page, now, before) {
  if (!page || page.problem || page.posted <= Math.max(postedIn(before), postedIn(now))) return false;
  const ids = page.menu.map(({ id }) => id);
  return !ids.length || areAll(ids, page.posted, now);
}

/**
 * The page of a work: { html, isGuests, guestIndex }. `isGuests`: it is one for a guest. `guestIndex`: the chapters,
 * where a guest had to ask for them first. `stored`: { work, chapters } as the library has them. `read` gives what a
 * page of a work says, { problem, posted, planned, menu, content }, or null. `isOvertaken` tells whether the work has
 * been saved since `stored` was read. A guest's page that does not show all is then no reason to ask as the reader, and
 * the answer is null.
 */
export async function fetchWorkQuietly(workId, stored, read, isOvertaken) {
  const url = `${WORKS}/${workId}?view_adult=true`;
  let guestsPage;
  let guestsAddress;
  const ask = (address, isEnough) => {
    const keepIfEnough = html => {
      if (!isEnough(html)) return false;
      guestsPage = html;
      guestsAddress = address;
      return true;
    };
    return getUrl(url, true, { guest: { url: address, isEnough: keepIfEnough } });
  };

  // The index with the session: no visit.
  const readersIndex = async () => readIndex(await getUrl(`${WORKS}/${workId}/navigate?view_adult=true`, true), workId);
  // To an account that sees whole works AO3 gives all of the work at `url`, and a long one does not come in time. From a
  // chapter that is gone it leads there, on iOS as the reader (requestManager.js). If that one is not gone, it was slow.
  const orFirstChapter = async error => {
    const asked = error?.request?.url;
    const isLed = Platform.OS === 'ios' && asked?.startsWith(`${WORKS}/${workId}/chapters/`);
    if (error?.name !== 'TimeoutError' || (asked !== url && !(isLed && (await isLoggedIn())))) throw error;
    const index = await readersIndex();
    const [begins] = index;
    if (!begins || (asked !== url && index.some(({ id }) => id === first))) throw error;
    const page = await getUrl(`${WORKS}/${workId}/chapters/${begins.id}?view_adult=true`, true);
    // The page that did not come would have told who may read the work (requestManager.js).
    await noteReadersOf(workId, page);
    return page;
  };

  const known = postedIn(stored);
  let [first] = ownIdsOf(stored);

  // Besides an older page, a guest can be shown less of a work of the reader's own: not the chapters that are not
  // posted yet, nor who wrote it if it is anonymous. The summary is with the first chapter.
  const isNamed = stored.work && stored.work.author !== ANONYMOUS;
  const showsAll = html => {
    const page = read(html);
    if (!page || page.problem || page.posted < known || (isNamed && !page.content.author)) return false;
    const ids = page.menu.map(({ id }) => id);
    return !ids.length || (ids[0] === first && areAll(ids, page.posted, stored));
  };
  // From a chapter that is gone AO3 leads to the first one, on iOS as the reader (requestManager.js): the second request
  // would bring the same page again, for one more visit.
  const isReadersFirst = html => {
    const page = read(html);
    return !!first && looksSignedIn(html) && !!page && !page.problem && !page.menu.some(({ id }) => id === first);
  };
  const isEnough = html => showsAll(html) || isReadersFirst(html) || isOvertaken();

  // If a work has or will have a second chapter, its own address leads on to the first one, and on iOS the cookies of
  // the reader come along then (requestManager.js). The address of a chapter leads nowhere, nor does that of the whole
  // work. That one is only for a work of one chapter: it can be long.
  let html;
  let guestIndex;
  if (!first && known === 1) {
    html = await ask(`${url}&view_full_work=true`, isEnough).catch(error => {
      // By now it can be too long to come in time, at each check: the index tells where it begins.
      if (error?.name !== 'TimeoutError' || error.request?.url === url) return orFirstChapter(error);
    });
  }
  if (!first && html === undefined) {
    // Also for a work that was added from a list, which names no chapters.
    const index = await ask(`${WORKS}/${workId}/navigate?view_adult=true`, page => {
      guestIndex = readIndex(page, workId);
      return guestIndex.length > 0 || isOvertaken();
    }).catch(orFirstChapter);
    if (index !== guestsPage) return { html: index };
    if (isOvertaken()) return null;
    first = guestIndex[0].id;
  }
  html ??= await ask(`${WORKS}/${workId}/chapters/${first}?view_adult=true`, isEnough).catch(orFirstChapter);
  if (html !== guestsPage || isReadersFirst(html)) return { html };
  if (!showsAll(html)) return null;

  // An older page can still call a work complete that goes on by now, and no check would ask for it again
  // (updateScope.js). Without a new chapter that is for the reader's own page to say, which on iOS this can be. It is
  // asked for at the guest's address: at that of the work an account that sees whole works gets all of it, and a long
  // one not in time, at each check.
  const isComplete = page => page?.posted === known && page.planned === known;
  if (stored.work?.chapterCount !== known && isComplete(read(html)) && !looksSignedIn(html) && !isOvertaken()) {
    const own = await getUrl(guestsAddress, true);
    if (!isComplete(read(own))) return { html: own };
  }
  // With a new chapter, more can have come since: the index for the reader tells.
  const { posted, planned, menu } = read(html);
  if (known > 0 && posted > known && planned === posted && !looksSignedIn(html) && !isOvertaken()) {
    const ids = (await readersIndex()).map(({ id }) => id);
    const isSame = ids.length === posted && areAll(ids, posted, { chapters: menu });
    // The summary is with the first chapter, which can be another one by now.
    const address = guestsAddress.replace(`/chapters/${first}?`, `/chapters/${ids[0] ?? first}?`);
    if (!isSame) return { html: await getUrl(address, true) };
  }
  return { html, isGuests: true, guestIndex };
}

const DAY = 24 * 60 * 60 * 1000;

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const SIGNS = Object.fromEntries(Object.entries(ENTITIES).map(([sign, entity]) => [entity, sign]));

// The name of a chapter as the menu on the page of a work gives it. One of more than 50 characters is cut after the
// 51st there (Chapter#abbreviated_display_title), where AO3 counts these signs as the entities it keeps for them. A
// warning at the end is left out by the app itself (fetchWork.js).
function inMenu(name) {
  const html = Array.from(name.replace(/[&<>]/g, sign => ENTITIES[sign]));
  const shown = html.length > 50 ? `${html.slice(0, 51).join('')}...` : html.join('');
  return shown.replace(/&(?:amp|lt|gt);/g, entity => SIGNS[entity]).replace(/\s*\[warning:.*\].*$/i, '');
}

/**
 * What a guest's page says of a work, as the reader's own would say it: where the two differ although the work is
 * the same, what is stored stays. Not so its tags: of those an account can hide some (hiddenTags.js).
 */
export function asReaderSees(metadata, posted, { work }) {
  // The day of the last update is that of the account's time zone.
  const isSame = posted === work?.currentChapter && Math.abs(metadata.updated - work.updated) <= DAY;
  return isSame ? { ...metadata, updated: work.updated } : metadata;
}

/**
 * The chapters as the page of a check has them, whoever it is for. Its menu gives less of a name than the index, and no
 * dates: what is stored of a chapter that is called the same stays. An account that sees whole works has no menu when
 * it opens a work: what is stored for it came from the index.
 */
export function withStoredNames(chapters, stored) {
  const before = new Map(stored.chapters.map(chapter => [chapter.id, chapter]));
  return chapters.map(chapter => {
    const old = before.get(chapter.id);
    if (!old) return chapter;
    // Its number stands before the name, and is another one where the author has put a chapter before it.
    const name = (old.name ?? '').replace(/^\d+/, chapter.number);
    const isSame = !chapter.date && inMenu(name) === chapter.name;
    return { ...chapter, name: isSame ? name : chapter.name, date: chapter.date ?? old.date };
  });
}
