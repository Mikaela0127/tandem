import { getDownloaded, isDownloaded } from '../../downloads/Downloader';
import getUrl from '../requestManager';
import { escapeStyleText, sanitizeStoredHtml, serializeElement } from './serializeHtml';

let DomParser = require('react-native-html-parser').DOMParser;

export async function fetchChapter(workId, chapterId, noWebview = false, signal) {
  let url;
  // A one-shot has no chapter id: fetchWork gives its chapter the negated work id.
  if (!chapterId || String(chapterId).replace('-', '') === String(workId)) {
    url = `https://archiveofourown.org/works/${workId}?view_adult=true`;
  } else {
    url = `https://archiveofourown.org/works/${workId}/chapters/${chapterId}?view_adult=true`;
  }

  console.log(`Fetching chapter from: ${url}`);
  const response = await getUrl(url, noWebview, { bulk: noWebview, signal });
  const doc = new DomParser().parseFromString(response, 'text/html');

  const chapterDiv = pickChapterBody(doc);

  if (!chapterDiv) {
    console.log('No chapter content found');
    return null;
  }

  console.log('chapterDiv', chapterDiv);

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

  return [serializeElement(chapterDiv), cssStyles ];
}

export async function fetchChapterWithTheme(workId, chapterId, currentTheme = null, settingsDAO) {

  const isDL = await isDownloaded(workId, chapterId);

  if (isDL) {
    console.log(`Using downloaded resource for chapter ${chapterId} on work ${workId}`);
  }

  const dataSource = isDL
    ? getDownloaded
    : fetchChapter;

  const content = await dataSource(workId, chapterId);
  if (!content) throw new Error(`No chapter text on the page for work ${workId}`);
  const [rawHtml, cssStyles] = content;
  const chapterHtml = isDL ? sanitizeStoredHtml(rawHtml) : rawHtml;

  const completeHtml = await createCompleteHtml(chapterHtml, cssStyles, currentTheme, settingsDAO);

  console.log(`Successfully fetched content for work ${workId}`);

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

  for (let i = 0; i < element.childNodes.length; i++) {
    const child = element.childNodes[i];
    text += child.nodeType === 3 ? child.nodeValue : getElementText(child) || "";
  }
  return text.trim() || null;
}

// The page runs none of its own scripts: what the reader needs is injected by React
// Native (injectedJavaScript, injectJavaScript), which a page policy does not cover.
// First in <head>, ahead of anything from the chapter. Images, styles, fonts and
// <base> stay unrestricted.
export const READER_PAGE_POLICY =
  '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'; object-src \'none\'">';

const DEFAULT_FONT_STACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
// What Preferences makes of a font file's name; anything else gets a fixed name, which
// only links the @font-face rule to the body.
const FONT_FAMILY_NAME = /^[A-Za-z0-9_-]+$/;
const CUSTOM_FONT_ALIAS = 'tdm-custom-font';

// Settings come from the database, which an imported backup replaces wholesale, so
// nothing from it reaches the <style> element unchecked.
function fontStyles(settings) {
  const s = settings || {};
  const size = Number(s.fontSize);
  // The same range as the Preferences slider.
  const fontSize =
    s.useCustomSize && Number.isFinite(size) && size > 0 ? `${Math.min(Math.max(size, 0.5), 3)}em` : '1em';
  if (!s.useCustomFont) return { fontFace: '', fontFamily: DEFAULT_FONT_STACK, fontSize };
  const name = FONT_FAMILY_NAME.test(String(s.fontFamily ?? '')) ? String(s.fontFamily) : CUSTOM_FONT_ALIAS;
  return {
    fontFace: `@font-face {font-family: '${name}'; src: url('${fontUrl(s.font)}')}`,
    fontFamily: `'${name}'`,
    fontSize,
  };
}

// The picker's local copy: a file: URI (content: also accepted). Characters that could
// end the CSS string or the <style> element are percent-encoded, which names the same
// file. Anything else loads nothing.
function fontUrl(value) {
  const url = String(value ?? '');
  if (!/^(file|content):/i.test(url)) return '';
  return url.replace(/['"\\<>()\s\u0000-\u001f\u007f]/g, c =>
    c.charCodeAt(0) < 0x80 ? `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}` : encodeURIComponent(c),
  );
}

export async function createCompleteHtml(chapterHtml, cssStyles, currentTheme, settingsDAO) {
  const themeCSS = currentTheme ? generateThemeCSS(currentTheme) : '';

  const settings = await settingsDAO.getSettings();
  const font = fontStyles(settings);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${READER_PAGE_POLICY}
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Chapter</title>
  <base href="https://archiveofourown.org" />
  <style>
    /* Theme variables */
    ${themeCSS}
    ${font.fontFace}
    
    .landmark {
        visibility: hidden;
        display: none;
    }
    
    .title {
      display: none;
    }
    
    .byline {
       display: none;
    }

    /* Base styles for better readability with theme integration */
    body {
      font-family: ${font.fontFamily};
      line-height: 1.6;
      max-width: 800px;
      margin: 0 auto;
      padding: 20px;
      background-color: var(--bg-color, #fff);
      color: var(--text-color, #333);
      transition: background-color 0.3s ease, color 0.3s ease;
      font-size: ${font.fontSize};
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
</head>
<body>
  <div id="workskin">
    ${chapterHtml}
  </div>
</body>
</html>`;
}

function generateThemeCSS(theme) {
  return `
    :root {
      --bg-color: ${theme.backgroundColor};
      --text-color: ${theme.textColor};
      --secondary-text-color: ${theme.secondaryTextColor};
      --card-bg-color: ${theme.cardBackground};
      --input-bg-color: ${theme.inputBackground};
      --border-color: ${theme.borderColor};
      --primary-color: ${theme.primaryColor};
      --icon-color: ${theme.iconColor};
      --placeholder-color: ${theme.placeholderColor};
    }
  `;
}
