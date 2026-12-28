import i18n from 'i18next';
import { Work } from '../../storage/models/work';
import getUrl from '../requestManager';
import { parseListDate } from '../../utils/dates';
import { CHOSE_NOT_TO_WARN, NONE_APPLY } from '../../utils/warningStatus';
import { looksSignedIn } from '../account/staleLogin';
import { forLog } from '../hideFromLog';
import { noteHiddenTags, showsHiddenTags } from '../worksScreen/hiddenTags';
import { chaptersIn } from '../worksScreen/workPageCheck';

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

function extractRequiredTags(workElement) {
    const requiredTags = workElement.getElementsByClassName("required-tags")[0];
    if (!requiredTags) return {};

    const tags = Array.from(requiredTags.getElementsByTagName("li"));
    const result = {};

    tags.forEach(tag => {
        const span = tag.getElementsByTagName("span")[0];
        if (!span) return;

        const className = span.getAttribute("class") || "";
        const title = span.getAttribute("title") || "";

        if (className.includes("rating")) {
            result.rating = title;
        } else if (className.includes("warnings")) {
            result.warnings = title;
            // An account that hides the warnings has this sign all the same.
            result.warningStatus = className.includes("warning-yes") ? "Yes" : className.includes("warning-no") ? NONE_APPLY : CHOSE_NOT_TO_WARN;
        } else if (className.includes("category")) {
            result.category = title;
        } else if (className.includes("complete")) {
            result.isCompleted = className.includes("complete-yes");
        }
    });

    return result;
}

function categorizeTagsByClass(workElement, hides) {
  const tagsContainer = workElement.getElementsByClassName('tags commas')[0];
  const fandomContainer = workElement.getElementsByClassName('fandoms heading')[0];

  const categorized = {
    fandoms: [],
    warnings: [],
    relationships: [],
    characters: [],
    freeforms: [],
  };
  const tagItems = Array.from(tagsContainer?.getElementsByTagName('li') ?? []);
  // Authors are shown those of their own works, whatever they hide.
  const isOwn = /(?:^|\s)own(?:\s|$)/.test(workElement.getAttribute('class') ?? '');

  let fandomAelements = Array.from(fandomContainer?.getElementsByTagName('a') ?? []);
  for (let i = 0; i < fandomAelements.length ; i++) {
    categorized.fandoms.push(getElementText(fandomAelements[i]));
  }

  tagItems.forEach(item => {
    const className = item.getAttribute('class') || '';
    const linkElement = item.getElementsByTagName('a')[0];
    const tagText = getElementText(linkElement);

    if (showsHiddenTags(linkElement)) {
      hides[className.includes('warnings') ? 'warnings' : 'freeforms'] = true;
    } else if (tagText) {
      if (className.includes('warnings')) {
        categorized.warnings.push(tagText);
        if (!isOwn) hides.warnings ??= false;
      } else if (className.includes('relationships')) {
        categorized.relationships.push(tagText);
      } else if (className.includes('characters')) {
        categorized.characters.push(tagText);
      } else if (className.includes('freeforms')) {
        categorized.freeforms.push(tagText);
        if (!isOwn) hides.freeforms ??= false;
      }
    }
  });

  return categorized;
}

/**
 * What AO3's own links to the pages of a list say; without them `hasNext` is undefined. When nothing says which
 * page is on show, it counts as the first: rather a request too many than a list that ends too early.
 */
export function extractPaginationInfo(doc) {
    const paginationElement = doc.getElementsByClassName("pagination", false)[0];
    if (!paginationElement) return { currentPage: 1, maxPages: 1 };

    const pageLinks = Array.from(paginationElement.getElementsByTagName("a"));
    const pageNumbers = pageLinks
        .map(link => {
            const href = link.getAttribute("href");
            if (href) {
                const match = href.match(/[?&]page=(\d+)/);
                return match ? parseInt(match[1], 10) : null;
            }
            return null;
        })
        .filter(num => num !== null);

    const currentSpan = paginationElement.getElementsByClassName("current", false)[0];
    const currentPage = parseInt(getElementText(currentSpan), 10) || 1;
    const maxPages = Math.max(currentPage, ...pageNumbers);

    return { currentPage, maxPages, hasNext: pageNumbers.length ? currentPage < maxPages : undefined };
}

// How many works a search found, from the heading over them ("1,234 Found"), or null.
function totalFound(doc) {
    for (const heading of Array.from(doc.getElementsByTagName("h3"))) {
        const match = getElementText(heading)?.match(/^([\d,.]+)\s+Found\b/);
        if (match) return parseInt(match[1].replace(/\D/g, ''), 10);
    }
    return null;
}

/**
 * The works among the entries of a list. One that is no work, such as the bookmark of a deleted one,
 * is left out, and so is one that cannot be read; if none can, it throws. `hides` gets the tags that the
 * account hides, as far as the list tells (hiddenTags.js).
 */
export function parseWorkElements(workElements, hides = {}) {
  const works = [];
  let failure = null;
  for (const workElement of workElements) {
    try {
      const work = parseWorkElement(workElement, hides);
      if (work) works.push(work);
    } catch (error) {
      console.error('An entry of the list could not be read:', forLog(error));
      failure ??= error;
    }
  }
  if (failure && !works.length) throw failure;
  return works;
}

// AO3 puts this many entries on a page. One that is no work fills it, too.
const PAGE_SIZE = 20;

/**
 * A list of AO3, which can be empty, and its page. `kind`: what the class of an entry has in it. Throws for a
 * page that is none of AO3's: all that AO3 says stands in one element, the network of a hotel does not know that.
 */
export function listOnPage(html, kind = 'work blurb') {
  const doc = new DomParser().parseFromString(html, 'text/html');
  const entries = Array.from(doc?.getElementsByTagName('li') ?? []).filter(li => li.getAttribute('class')?.includes(kind));
  // Of a text without any markup the parser makes a document without a root.
  if (!entries.length && !(doc?.documentElement && doc.getElementById('main'))) throw new Error(i18n.t('ao3_page_unknown'));
  // Without AO3's links to its pages, as for the newest works, a full page may be followed by another.
  const { hasNext = entries.length >= PAGE_SIZE } = extractPaginationInfo(doc);
  // An empty one ends the list, whatever its links say: the list has become shorter meanwhile.
  const hides = {};
  const works = parseWorkElements(entries, hides);
  // Before the reader has opened one of them, the library update has nothing else to go by. That the account hides
  // nothing, a list for a guest cannot tell, nor one of bookmarks, where "own" is said of the bookmark.
  const isTold = kind === 'work blurb' && looksSignedIn(html);
  noteHiddenTags(isTold ? hides : Object.fromEntries(Object.entries(hides).filter(([, isHidden]) => isHidden)));
  return { works, hasMore: entries.length > 0 && hasNext, doc };
}

// Where the title of a bookmark leads that is no work of AO3: to a series, or to AO3's page about a work elsewhere.
const NO_WORK = /^(?:https:\/\/archiveofourown\.org)?(\/(?:series|external_works)\/\d+)(?:[?#]|$)/;

function parseWorkElement(workElement, hides) {
    let workId = workElement.getAttribute("id")?.replace("work_", "") || null;

    if (!workId || workId.includes("bookmark")) {
      const classMatch = workElement.getAttribute("class")?.match(/(?:^|\s)work-(\d+)/);
      workId = classMatch ? classMatch[1] : null;
    }

    const heading = workElement.getElementsByTagName("h4")[0];
    const titleElement = heading?.getElementsByTagName("a")[0];
    // Deleted, or not revealed yet: nothing to open.
    if (!titleElement) return null;
    const authorElement = Array.from(heading?.getElementsByTagName("a") || [])
      .find(a => a.getAttribute("rel") === "author");

    const otherPage = workId ? null : titleElement.getAttribute("href")?.match(NO_WORK)?.[1];

    const requiredTags = extractRequiredTags(workElement);
    const categorizedTags = categorizeTagsByClass(workElement, hides);

    const allTags = [
      ...categorizedTags.fandoms,
      ...categorizedTags.relationships,
      ...categorizedTags.characters,
      ...categorizedTags.freeforms
    ];

    const summaryContainer = workElement.getElementsByClassName("userstuff summary")[0];

    const fullDescriptionText = getElementText(summaryContainer);
    let fullDescriptionHTML = "";
    if (summaryContainer && summaryContainer.childNodes) {
      for (let i = 0; i < summaryContainer.childNodes.length; i++) {
        fullDescriptionHTML += summaryContainer.childNodes[i].toString();
      }
    }
    fullDescriptionHTML = fullDescriptionHTML.trim() || null;

    const dateElement = workElement.getElementsByClassName("datetime")[0];
    const dateText = getElementText(dateElement);

    const stats = {};
    const statElements = workElement.getElementsByClassName("stats")[0];

    if (statElements) {
      const ddElements = Array.from(statElements.getElementsByTagName("dd"));
      ddElements.forEach(dd => {
        const className = dd.getAttribute("class") || "";
        const value = getElementText(dd);
        if (value) {
          stats[className] = value;
        }
      });
    }

    const chapterInfo = chaptersIn(stats.chapters);

    // AO3 leaves out a number of a work that is zero, and all of them of one it does not show
    // yet. A series, among bookmarks, has some of them and no chapters.
    const parseNumber = (str) => {
      if (!str) return stats.chapters ? 0 : "?";
      const num = parseInt(str.replace(/,/g, ''), 10);
      return isNaN(num) ? 0 : num;
    };

    return new Work({
      id: workId,
      address: otherPage ? `https://archiveofourown.org${otherPage}` : null,
      title: getElementText(titleElement) || "Work not found",
      // Without a link the author of a work is anonymous, as on its own page (fetchWork.js). Of a series or a
      // work outside AO3, among bookmarks, that is not known.
      author: getElementText(authorElement) || (workId ? 'Anonymous' : 'Unknown author'),
      kudos: parseNumber(stats.kudos),
      hits: parseNumber(stats.hits),
      language: stats.language || 'Unknown',
      updated: parseListDate(dateText),
      bookmarks: parseNumber(stats.bookmarks),
      words: stats.words || "?",
      tags: allTags,
      warnings: categorizedTags.warnings,
      description: fullDescriptionText,
      descriptionHTML: fullDescriptionHTML,
      chapters: [],
      currentChapter: chapterInfo?.current || "?",
      chapterCount: chapterInfo?.total || "?",
      rating: requiredTags.rating || 'Not Rated',
      category: requiredTags.category || 'None',
      warningStatus: requiredTags.warningStatus || 'NoWarningsApply',
      isCompleted: requiredTags.isCompleted
    });
}


export async function fetchFilteredWorks(filters = {}, page = 1) {
    try {
        let url = "https://archiveofourown.org/works";

        // If filters are provided, use search endpoint
        if (Object.keys(filters).length > 0) {
            url = "https://archiveofourown.org/works/search";
            const params = new URLSearchParams();

            // Add all filter parameters
            Object.entries(filters).forEach(([key, value]) => {
                if (value !== null && value !== undefined && value !== '') {
                    if (Array.isArray(value)) {
                        value.forEach(v => params.append(key, v));
                    } else {
                        params.append(key, value);
                    }
                }
            });

            // Add page parameter
            if (page > 1) {
                params.append('page', page.toString());
            }

            params.append('commit', 'Search');
            url += '?' + params.toString();
        } else {
            if (page > 1) {
                url += `?page=${page}`;
            }
        }

        let error = false;

        console.log('Fetching works');
        const response = await getUrl(url)

        if (error) {
          throw "Failed to load works";
        }

        const { works, hasMore, doc } = listOnPage(response);
        const paginationInfo = extractPaginationInfo(doc);

        console.log(`Found ${works.length} works on page ${paginationInfo.currentPage} of ${paginationInfo.maxPages}`);

        return {
            works,
            currentPage: paginationInfo.currentPage,
            maxPages: paginationInfo.maxPages,
            hasMore,
            total: totalFound(doc)
        };
    } catch (error) {
        console.error("Error fetching worksScreen:", forLog(error));
        throw error;
    }
}

//Old function for backward compatibility
export async function getRecentWorks() {
    const result = await fetchFilteredWorks({}, 1);
    return result.works;
}
