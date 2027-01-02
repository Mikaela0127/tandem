import { PixelRatio, Platform } from 'react-native';
import { pageVariables } from '../../reader/pageTheme';
import { readerTheme } from '../../reader/papers';
import { loadedReaderSettings } from '../../reader/readerSettings';
import { fontWait, pageTypeCss, typeStyles } from '../../reader/typeCss';
import { getDownloaded, isDownloaded } from '../../downloads/Downloader';
import { looksSignedIn } from '../account/staleLogin';
import { isFromAo3, NotFromAo3Error } from '../pageOfAo3';
import getUrl, { isLoggedIn } from '../requestManager';
import { hidesCreatorStyles, noteCreatorStyles } from './creatorStyles';
import { fetchChapters } from './fetchChapters';
import { readOnce } from './readOnce';
import { closeColumns, escapeStyleText, sanitizeStoredHtml, serializeElement } from './serializeHtml';
import { linkSeriesAsReader } from './seriesLinks';

let DomParser = require('react-native-html-parser').DOMParser;

// The number of chapters on the page of a work that has one: "1/1", "1/?".
const ONE_POSTED = /<dd class="chapters">\s*1\s*\//;

export async function fetchChapter(workId, chapterId, noWebview = false, signal) {
  const read = readOnce(html => new DomParser().parseFromString(closeColumns(html), 'text/html'));
  // With the session AO3 follows the account by itself; a guest has to say it.
  const guestStyle = noWebview && (await hidesCreatorStyles()) ? '&style=disable' : '';

  let guestsPage;
  // Without an id: from the work's own page.
  const load = async id => {
    const url = `https://archiveofourown.org/works/${workId}${id ? `/chapters/${id}` : ''}?view_adult=true`;
    console.log('Fetching a chapter');
    // Without an id a guest is given the whole work (quietWork.js): with a second chapter that is too much.
    const guest = {
      url: `${url}${id ? '' : '&view_full_work=true'}${guestStyle}`,
      isEnough: html => {
        const isEnough = (!!id || ONE_POSTED.test(html)) && !!read(html)?.getElementById('workskin');
        // On iOS it can be the reader's all the same (requestManager.js).
        if (isEnough && !looksSignedIn(html)) guestsPage = read(html);
        return isEnough;
      },
    };
    const html = await getUrl(url, noWebview, { bulk: noWebview, signal, guest });
    if (!noWebview) await noteCreatorStyles(html);
    const page = read(html);
    const isOther = !isFromAo3(html) && !(page && pickChapterBody(page));
    if (isOther) throw new NotFromAo3Error(`No chapter text for work ${workId}`);
    return page;
  };

  // A one-shot has no chapter id: fetchWork gives its chapter the negated work id.
  const isOnly = !chapterId || String(chapterId).replace('-', '') === String(workId);
  let doc;
  let menu;
  try {
    doc = await load(isOnly ? null : chapterId);
    menu = idsInMenu(doc);
  } catch (error) {
    if (error?.name !== 'TimeoutError') throw error;
    if (!isOnly) {
      // For a chapter that is gone AO3 leads to the address of the work, and there an account that sees whole works is
      // given all of it, at each try; on iOS the cookies come along after a guest, too (requestManager.js). The index
      // tells whether it is gone. It is the reader's: one for guests can be older.
      const canBeWhole = noWebview && (Platform.OS === 'ios' || error.request?.credentials === 'include');
      if (!canBeWhole || !(await isLoggedIn())) throw error;
      const index = await fetchChapters(workId, noWebview, null, signal);
      if (index.some(({ id }) => id === Number(chapterId))) throw error;
      return null;
    }
    // All of a work that has grown since can take longer than ky waits, at each try: its index names the chapters. The
    // reader, too, is given all of it with an account that sees whole works.
    menu = (await fetchChapters(workId, noWebview, noWebview ? () => true : null, signal)).map(({ id }) => id);
  }

  // The work can have more chapters by now, and its own page shows the first one, or all of them to an account that
  // sees whole works. If the author has put that one before the only one of then, the chapter is the oldest.
  const ids = menu.length ? menu : idsOnPage(doc);
  const isWhole = !menu.length && ids.length > 1;
  const oldest = Math.min(...ids);
  if (isOnly && ids.length && (!doc || isWhole || ids[0] !== oldest)) doc = await load(oldest);
  // For a chapter that the author has taken away AO3 leads to the work's own page, too.
  if (!isOnly && (ids.length ? !ids.includes(Number(chapterId)) : isWithoutParts(doc))) return null;

  const chapterDiv = pickChapterBody(doc);

  if (!chapterDiv) {
    console.log('No chapter content found');
    return null;
  }

  if (doc === guestsPage) await linkSeriesAsReader(doc, workId, signal);

  let cssStyles = '';

  const workDiv = doc.getElementsByClassName('work')[0];
  if (workDiv) {
    const styleElements = workDiv.getElementsByTagName('style');
    for (let i = 0; i < styleElements.length; i++) {
      const styleContent = getElementText(styleElements[i]);
      if (styleContent) {
        cssStyles += styleContent + '\n';
      }
    }
  }

  if (chapterDiv.getAttribute('id') === 'workskin') {
    const styleElements = chapterDiv.getElementsByTagName('style');
    for (let i = 0; i < styleElements.length; i++) {
      const styleContent = getElementText(styleElements[i]);
      if (styleContent) cssStyles += styleContent + '\n';
    }
  }

  const allStyleElements = doc.getElementsByTagName('style');
  for (let i = 0; i < allStyleElements.length; i++) {
    const styleContent = getElementText(allStyleElements[i]);
    if (styleContent && styleContent.includes('#workskin')) {
      cssStyles += styleContent + '\n';
    }
  }

  return [serializeElement(chapterDiv, classesIn(cssStyles)), cssStyles];
}

function idsInMenu(doc) {
  const options = doc.getElementById('selected_id')?.getElementsByTagName('option') ?? [];
  return Array.from(options, option => parseInt(option.getAttribute('value'), 10)).filter(id => id > 0);
}

// The chapters whose text is on the page: the title of each leads to its own address. Only AO3 gives ids, so nothing
// that an author wrote is taken for one.
function idsOnPage(doc) {
  return Array.from(doc.getElementsByClassName('chapter', false))
    .filter(part => /^chapter-\d+$/.test(part.getAttribute('id')))
    .map(part => part.getElementsByClassName('title')[0]?.getElementsByTagName('a')[0]?.getAttribute('href'))
    .map(address => Number(/\/chapters\/(\d+)/.exec(address)?.[1]))
    .filter(id => id > 0);
}

// The own page of a work that is to have one chapter gives its text without an id. The heading of the text stands in a
// part of its own on every page of a chapter.
const isWithoutParts = doc => doc.getElementById('work')?.parentNode?.getAttribute?.('id') === 'chapters';

const classesIn = css => new Set(Array.from(css.matchAll(/\.(-?[_a-z][\w-]*)/gi), ([, name]) => name));

export async function fetchChapterWithTheme(workId, chapterId, currentTheme = null) {

  const isDL = await isDownloaded(workId, chapterId);

  if (isDL) {
    console.log('Using the downloaded chapter');
  }

  const dataSource = isDL
    ? getDownloaded
    : fetchChapter;

  const content = await dataSource(workId, chapterId);
  if (!content) throw new Error(`No chapter text for work ${workId}`);
  const [rawHtml, cssStyles] = content;
  const chapterHtml = isDL ? sanitizeStoredHtml(rawHtml, classesIn(cssStyles)) : rawHtml;

  const completeHtml = await createCompleteHtml(chapterHtml, cssStyles, currentTheme);

  console.log('Successfully fetched the chapter');

  return completeHtml;
}

// AO3 uses .userstuff for more than chapters: site-wide notices (the admin banner,
// announcements), comments and summaries. The fallback must never take one of those
// for the chapter.
const NOT_CHAPTER_IDS = ['admin-banner', 'header', 'footer', 'feedback'];
const NOT_CHAPTER_CLASSES = ['announcement', 'comment', 'summary'];

function isOutsideChapter(element) {
  for (let node = element; node && node.nodeType === 1; node = node.parentNode) {
    const id = node.getAttribute && node.getAttribute('id');
    const classes = ((node.getAttribute && node.getAttribute('class')) || '').split(/\s+/);
    if (NOT_CHAPTER_IDS.includes(id) || classes.some(c => NOT_CHAPTER_CLASSES.includes(c))) return true;
  }
  return false;
}

// #workskin holds the work; without it, the longest .userstuff that can be a
// chapter. Nothing at all rather than a notice shown as the chapter.
export function pickChapterBody(doc) {
  const workskin = doc.getElementById('workskin');
  if (workskin) return workskin;
  const userstuffDivs = doc.getElementsByClassName('userstuff');
  let longest = null;
  let maxLen = 0;
  for (let i = 0; i < userstuffDivs.length; i++) {
    if (isOutsideChapter(userstuffDivs[i])) continue;
    const txt = getElementText(userstuffDivs[i]) || '';
    if (txt.length > maxLen) {
      maxLen = txt.length;
      longest = userstuffDivs[i];
    }
  }
  return longest;
}

function getElementText(element) {
  if (!element) return null;
  let text = "";
  if (element.nodeType === 3) return element.nodeValue?.trim() || null;

  // A comment has null for its children.
  for (let i = 0; i < (element.childNodes?.length ?? 0); i++) {
    const child = element.childNodes[i];
    text += child.nodeType === 3 ? child.nodeValue : getElementText(child) || "";
  }
  return text.trim() || null;
}

// The page runs none of its own scripts: what the reader needs is injected by React
// Native (injectedJavaScript, injectJavaScript), which a page policy does not cover.
// Pictures that the author put in with http:// are asked for with https: iOS, and Android
// from 9 on, load nothing without it. Older ones lose those of a host that has no https.
// First in <head>, ahead of anything from the chapter. Images, styles, fonts and <base>
// stay unrestricted.
export const READER_PAGE_POLICY =
  '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'; object-src \'none\'; upgrade-insecure-requests">';

// Without a smallest scale, Android gives the page's window the size of the whole page zoomed out, as
// soon as a table or a line in it is too wide: a screen, a side and the end are not where they show then.
const VIEWPORT = 'width=device-width, initial-scale=1.0, minimum-scale=1.0';

/** The page of a chapter. `appTheme` is the app's: which paper goes with it, the settings say. */
export async function createCompleteHtml(chapterHtml, cssStyles, appTheme) {
  const settings = await loadedReaderSettings();
  const themeCSS = appTheme ? generateThemeCSS(readerTheme(appTheme, settings)) : '';
  // AO3's own, where the chapter has it: the work's rules for it would count twice in one more.
  const skin = /^\s*<div[^>]* id="workskin"/.test(chapterHtml) ? chapterHtml : `<div id="workskin">${chapterHtml}</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${READER_PAGE_POLICY}
  <meta charset="UTF-8">
  <meta name="viewport" content="${VIEWPORT}">
  <title>Chapter</title>
  <base href="https://archiveofourown.org" />
  <style>
    /* Theme variables */
    ${themeCSS}
    
    .landmark {
        visibility: hidden;
        display: none;
    }
    
    /* AO3's headings of work and chapter. What the author wrote is in .userstuff. */
    .title, .byline {
      display: none;
    }

    .userstuff .title, .userstuff .byline {
      display: revert;
    }

    /* Base styles for better readability with theme integration */
    body {
      margin: 0 auto;
      background-color: var(--bg-color, #fff);
      color: var(--text-color, #333);
      transition: background-color 0.3s ease, color 0.3s ease;
      overflow-wrap: break-word;
    }
    
    #workskin h1, #workskin h2, #workskin h3, #workskin h4, #workskin h5, #workskin h6 {
      color: var(--text-color, #333);
      border-bottom: 2px solid var(--primary-color, #3b82f6);
      padding-bottom: 8px;
      margin-bottom: 16px;
    }
    
    #workskin p {
      color: var(--text-color, #333);
      margin-bottom: 12px;
    }
    
    #workskin a {
      color: var(--primary-color, #3b82f6);
    }
    
    #workskin a:hover {
      text-decoration: underline;
    }
    
    #workskin blockquote {
      border-left: 4px solid var(--primary-color, #3b82f6);
      background-color: var(--input-bg-color, #f3f4f6);
      padding: 16px;
      margin: 16px 0;
      border-radius: 4px;
      color: var(--text-color, #333);
    }
    
    #workskin .notes {
      background-color: var(--input-bg-color, #f3f4f6);
      border: 1px solid var(--border-color, #e5e7eb);
      border-radius: 8px;
      padding: 16px;
      margin: 16px 0;
    }
    
    #workskin .notes h3 {
      color: var(--secondary-text-color, #6b7280);
      margin-top: 0;
      border-bottom: 1px solid var(--border-color, #e5e7eb);
    }
    
    #workskin .title a {
      color: var(--primary-color, #3b82f6);
      font-weight: bold;
    }
    
    /* Image Specific Styles */
    #workskin img {
      max-width: 100%; /* Ensures images don't overflow the container */
      height: auto; /* Maintains aspect ratio */
      display: block; /* Allows margin: auto for centering */
      margin-left: auto;
      margin-right: auto;
    }

    /* Ensure custom work styles still work but respect theme colors where appropriate */
    #workskin *:not([style*="color"]) {
      color: inherit;
    }
    
    /* AO3 extracted styles (will override theme styles where specifically defined) */
    ${escapeStyleText(cssStyles || '')}
  </style>
  ${typeStyles(pageTypeCss(settings, PixelRatio.getFontScale()))}
  ${fontWait(settings)}
</head>
<body>
  ${skin}
</body>
</html>`;
}

function generateThemeCSS(theme) {
  const lines = Object.entries(pageVariables(theme)).map(([name, value]) => `      ${name}: ${value};`);
  return `
    :root {
${lines.join('\n')}
    }
  `;
}
