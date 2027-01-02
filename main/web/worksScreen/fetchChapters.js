import { isFromAo3, NotFromAo3Error } from '../pageOfAo3';
import getUrl from '../requestManager';
import { readOnce } from './readOnce';

let DomParser = require('react-native-html-parser').DOMParser;

class Chapter {
  constructor({ id, name, workId, date }) {
    this.id = id;
    this.name = name;
    this.workId = workId;
    this.date = date;
  }
}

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

function parseChapterElements(chapterElements, workId) {
  return chapterElements.map(chapterElement => {
    const linkElement = chapterElement.getElementsByTagName("a")[0];
    const dateElement = chapterElement.getElementsByClassName("datetime")[0];

    if (!linkElement) return null;

    const href = linkElement.getAttribute("href");
    const chapterName = getElementText(linkElement);
    const dateText = getElementText(dateElement);

    let chapterId = null;
    if (href) {
      const match = href.match(/\/chapters\/(\d+)/);
      if (match) {
        // A number, as the database keeps it and as the work page's menu gives it: with
        // text no stored chapter is found again, and saving the work a second time fails.
        chapterId = parseInt(match[1], 10);
      }
    }

    const cleanDate = dateText ? dateText.replace(/[()]/g, '') : null;

    return new Chapter({
      id: chapterId,
      name: chapterName,
      workId: workId,
      date: cleanDate
    });
  }).filter(chapter => chapter !== null);
}

// The chapters on the page of a work's index. None if it is another page, or was cut off
// inside the list.
export function readIndex(html, workId) {
  const doc = new DomParser().parseFromString(html, "text/html");
  const chapterList = doc?.getElementsByClassName("chapter index group")[0];
  const chapters = parseChapterElements(Array.from(chapterList?.getElementsByTagName("li") ?? []), workId);
  return chapters.some(({ id }) => !id) ? [] : chapters;
}

// `areAll`: where the work's page has just come as a page for a guest, whether these ids are
// those of all its chapters. The index, too, is then asked for without the session
// (requestManager.js), and with it if they are not. `signal`: as for getUrl.
export async function fetchChapters(workId, noWebview = false, areAll = null, signal) {
  const url = `https://archiveofourown.org/works/${workId}/navigate?view_adult=true`;

  console.log('Fetching the index of chapters');
  const read = readOnce(html => readIndex(html, workId));
  const isEnough = html => {
    const ids = read(html).map(({ id }) => id);
    return ids.length > 0 && areAll(ids);
  };
  const guest = areAll ? { url, isEnough } : undefined;
  // Tandem: a failed request, or a page that is not the index (an error or login
  // page), throws. Both used to return [], which the caller reads as "one-shot"
  // and then deletes the work's real chapters. Every work has an index with at
  // least one chapter, a one-shot included.
  const html = await getUrl(url, noWebview, { guest, signal });
  const chapters = read(html);
  if (!chapters.length) {
    const message = `No chapter index on the page for work ${workId}`;
    throw isFromAo3(html) ? new Error(message) : new NotFromAo3Error(message);
  }

  console.log(`Found ${chapters.length} chapters`);
  return chapters;
}
