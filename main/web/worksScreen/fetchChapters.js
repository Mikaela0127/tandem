import getUrl from '../requestManager';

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

export async function fetchChapters(workId, noWebview = false) {
  const url = `https://archiveofourown.org/works/${workId}/navigate?view_adult=true`;

  console.log(`Fetching chapters from: ${url}`);
  // Tandem: a failed request, or a page that is not the index (an error or login
  // page), throws. Both used to return [], which the caller reads as "one-shot"
  // and then deletes the work's real chapters. Every work has an index with at
  // least one chapter, a one-shot included.
  const response = await getUrl(url, noWebview);
  const doc = new DomParser().parseFromString(response, "text/html");

  const chapterList = doc?.getElementsByClassName("chapter index group")[0];
  const chapters = parseChapterElements(Array.from(chapterList?.getElementsByTagName("li") ?? []), workId);
  // So does an index that was cut off inside its list.
  if (!chapters.length || chapters.some(({ id }) => !id)) {
    throw new Error(`No chapter index on the page for work ${workId}`);
  }

  console.log(`Found ${chapters.length} chapters for work ${workId}`);
  return chapters;
}
