import { Work } from '../../storage/models/work';
import { getJsonSettings } from '../../storage/jsonSettings';
import { fetchChapters } from './fetchChapters';
import { areAll, asReaderSees, bringsMore, fetchWorkQuietly, withStoredNames } from './quietWork';
import { readOnce } from './readOnce';
import { hiddenTags, noteHiddenTags, showsHiddenTags, withoutHiddenTags, withStoredTags } from './hiddenTags';
import { chaptersIn, workPageProblem } from './workPageCheck';
import { getUsername } from '../../storage/Credentials';
import { processQueue } from '../../downloads/DownloadManager';
import getUrl from '../requestManager';
import { looksSignedIn } from '../account/staleLogin';
import { isFromAo3, NotFromAo3Error } from '../pageOfAo3';
import { rememberDownloadLinks } from '../download/exportWork';
import { onlyChapterId } from '../../storage/chapterIds';
import { keepOnlyChapter } from '../../storage/onlyChapter';
import { forLog } from '../hideFromLog';

let DomParser = require('react-native-html-parser').DOMParser;

function getElementText(element) {
  if (!element) return null;
  let text = "";
  if (element.nodeType === 3) return element.nodeValue?.trim() || null;

  for (let i = 0; i < element.childNodes.length; i++) {
    const child = element.childNodes[i];
    text += child.nodeType === 3 ? child.nodeValue : getElementText(child) || "";
  }
  return text.trim() || null;
}

function parseDate(dateString) {
  if (!dateString) return null;
  try {
    return new Date(dateString).getTime();
  } catch {
    return null;
  }
}

const parseChapters = text => chaptersIn(text) ?? { current: 1, total: null };

function extractWorkMetadata(doc) {
  const result = {
    rating: null,
    warnings: [],
    category: null,
    language: null,
    tags: [],
    freeforms: [],
    // Which of them the account hides, as far as this page tells.
    hides: {},
    published: null,
    words: null,
    chapters: null,
    comments: null,
    kudos: null,
    bookmarks: null,
    hits: null
  };

  const dlElements = doc.getElementsByTagName("dl");
  let metaDL = null;
  for (let i = 0; i < dlElements.length; i++) {
    if (dlElements[i].getAttribute("class") === "work meta group") {
      metaDL = dlElements[i];
      break;
    }
  }

  if (!metaDL) return result;

  const dtElements = metaDL.getElementsByTagName("dt");
  const ddElements = metaDL.getElementsByTagName("dd");

  for (let i = 0; i < dtElements.length && i < ddElements.length; i++) {
    const dtClass = dtElements[i].getAttribute("class");
    const ddElement = ddElements[i];

    if (dtClass === "rating tags") {
      const ratingLink = ddElement.getElementsByTagName("a")?.[0];
      if (ratingLink) {
        result.rating = getElementText(ratingLink);
      }
    } else if (dtClass === "warning tags") {
      const warningLinks = ddElement.getElementsByTagName("a");
      for (let j = 0; j < warningLinks.length; j++) {
        result.hides.warnings = showsHiddenTags(warningLinks[j]);
        if (result.hides.warnings) continue;
        const warningText = getElementText(warningLinks[j]);
        if (warningText) {
          result.warnings.push(warningText);
        }
      }
    } else if (dtClass === "category tags") {
      // Every category, written as in AO3's listings ("F/M, M/M").
      const categoryLinks = Array.from(ddElement.getElementsByTagName("a"));
      result.category = categoryLinks.map(getElementText).filter(Boolean).join(', ') || null;
    } else if (dtClass === "language") {
      result.language = getElementText(ddElement);
    } else if (
      dtClass === 'fandom tags' ||
      dtClass === 'relationship tags' ||
      dtClass === 'character tags' ||
      dtClass === 'freeform tags'
    ) {
      // The additional tags apart: an account can hide them (hiddenTags.js).
      const tags = dtClass === 'freeform tags' ? result.freeforms : result.tags;
      const tagLinks = ddElement.getElementsByTagName('a');
      for (let j = 0; j < tagLinks.length; j++) {
        if (dtClass === 'freeform tags') {
          result.hides.freeforms = showsHiddenTags(tagLinks[j]);
          if (result.hides.freeforms) continue;
        }
        const tagText = getElementText(tagLinks[j]);
        if (tagText) {
          tags.push(tagText);
        }
      }
    } else if (dtClass === 'stats') {
      const statsDL = ddElement.getElementsByTagName('dl')?.[0];
      if (statsDL) {
        const statsDTs = statsDL.getElementsByTagName('dt');
        const statsDDs = statsDL.getElementsByTagName('dd');

        for (let j = 0; j < statsDTs.length && j < statsDDs.length; j++) {
          const statClass = statsDTs[j].getAttribute('class');
          const statText = getElementText(statsDDs[j]);

          if (statClass === 'published') {
            result.published = parseDate(statText);
          } else if (statClass === 'status') {
            // "Updated" or "Completed": only works with several chapters have it. The number of chapters says which.
            result.updated = parseDate(statText);
          } else if (statClass === 'words') {
            result.words =
              parseInt(statText?.replace(/,/g, '') || '0', 10) || 0;
          } else if (statClass === 'chapters') {
            result.chapters = statText;
          } else if (statClass === 'hits') {
            result.hits = parseInt(statText?.replace(/,/g, '') || '0', 10) || 0;
          } else if (statClass === 'comments') {
            result.comments =
              parseInt(statText?.replace(/,/g, '') || '0', 10) || 0;
          } else if (statClass === 'kudos') {
            result.kudos =
              parseInt(statText?.replace(/,/g, '') || '0', 10) || 0;
          } else if (statClass === 'bookmarks') {
            const bookmarkLink = statsDDs[j].getElementsByTagName('a')?.[0];
            const bookmarkText = bookmarkLink
              ? getElementText(bookmarkLink)
              : statText;
            result.bookmarks =
              parseInt(bookmarkText?.replace(/,/g, '') || '0', 10) || 0;
          }
        }
      }
    }
  }

  return result;
}

function extractChapters(doc) {
  const chapters = [];

  const selectElement = doc.getElementById("selected_id");
  if (!selectElement) return chapters;

  const options = selectElement.getElementsByTagName("option");

  for (let i = 0; i < options.length; i++) {
    const option = options[i];
    const chapterId = option.getAttribute("value");
    const optionText = getElementText(option);

    if (!chapterId || !optionText) continue;

    const match = optionText.match(/^(\d+)\.\s+(.+?)(?:\s+\[warning:.*\])?$/);

    if (match) {
      const chapterNumber = parseInt(match[1], 10);
      let chapterName = match[2].trim();

      chapterName = chapterName.replace(/\s*\[warning:.*\].*$/i, '').trim();

      chapters.push({
        id: parseInt(chapterId, 10),
        workId: null,
        number: chapterNumber,
        name: `${chapterNumber}. ${chapterName}`,
        date: null
      });
    }
  }

  return chapters;
}

// AO3 shows the summary of a work with its first chapter alone, which can be a draft that only its author sees. The
// part of each chapter has its number, in which the drafts are counted.
function isLaterChapter(doc) {
  const parts = Array.from(doc.getElementById('chapters')?.childNodes ?? []);
  const numbers = parts.map(part => /^chapter-(\d+)$/.exec(part.getAttribute?.('id'))?.[1]);
  return Number(numbers.find(Boolean)) > 1;
}

export function extractWorkContent(doc) {
  const result = {
    title: null,
    author: null,
    summary: null,
    summaryHTML: ""
  };

  const workskinElement = doc.getElementById("workskin");
  if (!workskinElement) return result;

  const h2Elements = workskinElement.getElementsByTagName("h2");
  for (let i = 0; i < h2Elements.length; i++) {
    if (h2Elements[i].getAttribute("class") === "title heading") {
      result.title = getElementText(h2Elements[i]);
      break;
    }
  }

  const h3Elements = workskinElement.getElementsByTagName("h3");
  for (let i = 0; i < h3Elements.length; i++) {
    if (h3Elements[i].getAttribute("class") === "byline heading") {
      const authorLink = h3Elements[i].getElementsByTagName("a")?.[0];
      if (authorLink) {
        result.author = getElementText(authorLink);
      }
      break;
    }
  }

  // That of a chapter stands in the chapter's own part.
  const isPreface = div => div.getAttribute("class") === "preface group";
  const preface = Array.from(workskinElement.getElementsByTagName("div")).find(isPreface);
  const divElements = preface?.getElementsByTagName("div") ?? [];
  for (let i = 0; i < divElements.length; i++) {
    if (divElements[i].getAttribute("class") === "summary module") {
      const blockquote = divElements[i].getElementsByTagName("blockquote")?.[0];
      if (blockquote) {
        result.summary = getElementText(blockquote);

        if (blockquote && blockquote.childNodes) {
          for (let j = 0; j < blockquote.childNodes.length; j++) {
            result.summaryHTML += blockquote.childNodes[j].toString();
          }
        }
        result.summaryHTML = result.summaryHTML.trim() || null;
      }
      break;
    }
  }

  return result;
}

// The accounts of its authors: the page names each with a link to theirs. None if it is anonymous.
function extractAccounts(doc) {
  const headings = Array.from(doc.getElementById('workskin')?.getElementsByTagName('h3') ?? []);
  const byline = headings.find(heading => heading.getAttribute('class') === 'byline heading');
  return Array.from(byline?.getElementsByTagName('a') ?? [])
    .map(link => /^\/users\/([^/?#]+)/.exec(link.getAttribute('href'))?.[1])
    .filter(Boolean);
}

async function isReader(accounts) {
  const name = (await getUsername())?.toLowerCase();
  return accounts.some(account => account.toLowerCase() === name);
}

// What the page of a work says, or null when it is none that can be read. `problem`: why it must not be saved.
function readWorkPage(html) {
  const doc = new DomParser().parseFromString(html, 'text/html');
  if (!doc) return null;
  const metadata = extractWorkMetadata(doc);
  const content = extractWorkContent(doc);
  const stats = { title: content.title, chapterStat: metadata.chapters };
  const { current: posted, total: planned } = parseChapters(metadata.chapters);
  return {
    metadata,
    content,
    accounts: extractAccounts(doc),
    menu: extractChapters(doc),
    isLater: isLaterChapter(doc),
    posted,
    planned,
    stats,
    problem: workPageProblem(stats),
  };
}

// How often each work has been saved since the app was started. The request of a check can wait for minutes: if the
// reader opens the work meanwhile, what is stored by then can be newer than the answer.
const saves = new Map();
const savesOf = workId => saves.get(String(workId)) ?? 0;

// A work is saved in several steps: a check that read or saved it between them would count too few chapters.
let lastTurn = Promise.resolve();
function inTurn(task) {
  const done = lastTurn.then(task);
  lastTurn = done.catch(() => {});
  return done;
}

const asStored = ({ work, chapters }) => work && Object.assign(work, { chapters });

// `rethrow`: a failed request rejects instead of resolving to null, so the library
// update can tell AO3 failing (stop) from one work that is gone (skip).
export async function fetchWorkFromWorkID(workId, workDAO, chapterDAO, force = false, downloadOnUpdate = false, noWebview = false, { rethrow = false } = {}) {
  try {
    if (!force) {
      const cachedWork = await workDAO.get(workId);

      if (cachedWork) {
        const cachedChapters = await chapterDAO.getChaptersForWork(workId);

        if (cachedChapters && cachedChapters.length > 0) {
          console.log(
            `[Cache] Returning complete work with ${cachedChapters.length} chapters.`,
          );
          // Again: the app can have been ended after it had stored the chapters.
          await keepOnlyChapter(workId, cachedChapters);
          cachedWork.chapters = cachedChapters;
          return cachedWork;
        } else {
          console.log(
            '[Cache] Work exists, but has NO chapters. Fetching from web...',
          );
        }
      }
    }

    const url = `https://archiveofourown.org/works/${workId}?view_adult=true`;
    console.log('[Web] Fetching work');

    const read = readOnce(readWorkPage);
    let stored;
    let savesSeen;
    const readStored = () => inTurn(async () => {
      savesSeen = savesOf(workId);
      const work = await workDAO.get(workId);
      return { work, chapters: await chapterDAO.getChaptersForWork(workId) };
    });
    const isOvertaken = () => noWebview && savesOf(workId) !== savesSeen;
    let answer;
    if (noWebview) {
      stored = await readStored();
      answer = await fetchWorkQuietly(workId, stored, read, isOvertaken);
      if (isOvertaken()) {
        const before = stored;
        stored = await readStored();
        if (!answer || !bringsMore(read(answer.html), stored, before)) return asStored(stored);
      }
    } else {
      answer = await getUrl(url).then(html => ({ html }), async error => {
        // To an account that sees whole works AO3 gives all of it here, and a long one does not come in time.
        if (error?.name !== 'TimeoutError') throw error;
        const index = await fetchChapters(workId);
        return { html: await getUrl(`https://archiveofourown.org/works/${workId}/chapters/${index[0].id}?view_adult=true`), index };
      });
    }
    const { html, isGuests, guestIndex, index } = answer;
    rememberDownloadLinks(workId, html);
    const page = read(html);

    // Tandem: a page that is not this work (workPageCheck.js) is a failed fetch.
    if (!page || page.problem) {
      const problem = page?.problem ?? 'cannot be read';
      if (!isFromAo3(html)) throw new NotFromAo3Error(`Work not saved: ${problem}`);
      console.error(`[Web] Work not saved: ${problem}`);
      return null;
    }
    const { content } = page;
    let { metadata } = page;

    const useIndex = (await getJsonSettings()).showChapterDate;
    // A guest who has been at the index already would get the same one again.
    const asGuest = isGuests && !guestIndex;
    const fetchIndex = () => fetchChapters(workId, noWebview, asGuest ? ids => areAll(ids, page.posted, stored) || isOvertaken() : null);
    // The names in the menu are cut.
    let rawChapters = index && page.menu.length ? index : page.menu;
    if (useIndex && rawChapters !== index) rawChapters = guestIndex?.length >= page.posted ? guestIndex : await fetchIndex();

    // Tandem: AO3's whole-work view (an account preference) has no chapter menu, nor has the page of
    // a work of one chapter; the index still lists the chapters. That one chapter is asked for only if
    // the work has, or had when it was read, chapters with ids of their own (from the index, or because
    // the author took others away): what was read and saved is under those.
    if (!useIndex && !rawChapters.length &&
        (workPageProblem({ ...page.stats, chaptersFound: 0 }) || (await chapterDAO.hadOwnIds(workId)))) {
      rawChapters = await fetchIndex();
    }

    const problem = workPageProblem({ ...page.stats, chaptersFound: rawChapters.length });
    if (problem) {
      console.error(`[Web] Work not saved: ${problem}`);
      return null;
    }

    if (rawChapters.length === 0) {
      console.log('No chapters found in dropdown. Assuming One-Shot.');
      rawChapters = [
        {
          id: onlyChapterId(workId),
          workId: workId,
          number: 1,
          name: content.title || 'One-shot',
          date: metadata.published
            ? new Date(metadata.published).getTime()
            : Date.now(),
        },
      ];
    }

    if (stored) rawChapters = withStoredNames(rawChapters, stored);
    if (isGuests) metadata = asReaderSees(metadata, page.posted, stored);
    // On iOS a guest can have been led on to the reader's own page (requestManager.js).
    const isReadersPage = looksSignedIn(html);
    if (isGuests && !isReadersPage) {
      const hides = await hiddenTags(stored.work);
      // Authors are shown those of their own work, whatever they hide.
      const isHidden = (hides.warnings || hides.freeforms) && !(await isReader(page.accounts));
      metadata = withoutHiddenTags(metadata, isHidden ? hides : {}, stored.work);
    } else {
      const { hides } = metadata;
      if (isReadersPage && !html.includes(`href="/works/${workId}/edit"`)) await noteHiddenTags(hides);
      const isHidden = hides.warnings || hides.freeforms;
      metadata = withStoredTags(metadata, hides, isHidden ? stored?.work ?? (await workDAO.get(workId)) : null);
    }

    const cleanChapters = rawChapters.map((ch, index) => ({
      id: ch.id,
      workId: workId,
      number: ch.number || index + 1,
      name: ch.name || `Chapter ${index + 1}`,
      date: ch.date ? new Date(ch.date).getTime() : Date.now(),
    }));

    const chapterInfo = parseChapters(metadata.chapters);
    // A check can have got a page further on, because the author has put a chapter before the first one (quietWork.js),
    // and while that one is a draft every page is.
    const storedWork = page.isLater ? stored?.work ?? (await workDAO.get(workId)) : null;
    const description = page.isLater ? storedWork?.description : content.summary;
    const descriptionHTML = page.isLater ? storedWork?.descriptionHTML : content.summaryHTML;

    const work = new Work({
      id: workId,
      title: content.title || 'Unknown Title',
      author: content.author || 'Anonymous',
      kudos: metadata.kudos || 0,
      hits: metadata.hits || 0,
      language: metadata.language || 'English',
      updated: metadata.updated || metadata.published || Date.now(),
      bookmarks: metadata.bookmarks || 0,
      words: metadata.words || "?",
      tags: [...metadata.tags, ...metadata.freeforms],
      warnings: metadata.warnings || [],
      description: description || '',
      descriptionHTML: descriptionHTML || '',
      chapters: cleanChapters,
      currentChapter: chapterInfo.current,
      chapterCount: chapterInfo.total || "?",
      rating: metadata.rating || 'Not Rated',
      category: metadata.category || 'None',
      warningStatus: metadata.warningStatus,
      isCompleted: chapterInfo.current === chapterInfo.total ? 1 : 0,
    });
    // For newChapters (updateScope.js). It is not stored.
    if (stored) work.isReaders = await isReader(page.accounts);

    const isSaved = await inTurn(async () => {
      // While the index was on its way.
      if (isOvertaken()) return false;
      // The chapters first: the library update finds new ones by the count saved with the
      // work, so an interrupted save leaves them to be found again.
      console.log(`[DB] Syncing ${cleanChapters.length} chapters...`);
      const known = (await chapterDAO.getChaptersForWork(workId)).filter(({ id }) => id !== onlyChapterId(workId));
      const isLate = (await chapterDAO.syncChaptersForWork(workId, cleanChapters, downloadOnUpdate)) === false;
      if (!isLate) saves.set(String(workId), savesOf(workId) + 1);
      // The one that was the only chapter can be gone by now: the next one is not it.
      await keepOnlyChapter(workId, [...known, ...cleanChapters]);

      console.log(`[DB] Updating Work Metadata...`);
      // Else the work would be a complete one of one chapter.
      if (!isLate) await workDAO.add(work);
      return true;
    });
    if (!isSaved) return asStored(await readStored());
    const jsonSetting = await getJsonSettings();
    if (jsonSetting.downloadOnUpdate && downloadOnUpdate) {
      processQueue()
    }

    console.log('Successfully fetched and cached the work');
    return work;
  } catch (error) {
    console.error('Error fetching work:', forLog(error));
    if (rethrow) throw error;
    return null;
  }
}