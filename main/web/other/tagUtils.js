import getUrl from '../requestManager';
import { tagAddress } from './tagAddress';

let DomParser = require('react-native-html-parser').DOMParser;

/**
 * What AO3's page of a tag says about it: whether it is a main tag, and for a synonym the name of its
 * main tag (`canonicalFor`).
 */
export async function checkTagCanonical(tagName) {
  if (!tagName) {
    throw new Error('checkTagCanonical: tagName is required');
  }

  const url = tagAddress(tagName);

  console.log(`Checking tag: ${url}`);

  let response;
  try {
    response = await getUrl(url);
  } catch (error) {
    console.error('checkTagCanonical: network error', error);
    throw error;
  }

  if (!response) {
    return { isCanonical: false, exists: false, category: null, canonicalFor: null };
  }

  const doc = new DomParser().parseFromString(response, 'text/html');

  const mainDiv = doc.getElementById('main');
  if (!mainDiv) {
    return { isCanonical: false, exists: false, category: null, canonicalFor: null };
  }

  const allLinks = Array.from(doc.getElementsByTagName('a'));
  const canonicalLink = allLinks.find(
    a => (a.getAttribute('href') || '').includes('/faq/glossary#canonicaldef')
  );

  const isCanonical = Boolean(canonicalLink);


  let category = null;
  if (isCanonical && canonicalLink) {
    const parentP = canonicalLink.parentNode;
    if (parentP) {
      const fullText = getNodeText(parentP);
      const categoryMatch = fullText.match(/belongs to the (.+?) Category/i);
      if (categoryMatch) {
        category = categoryMatch[1].trim();
      }
    }
  }

  // AO3 names the main tag in a block of its own. The page of a tag that is neither lists works, and
  // what their authors wrote can read the same.
  const merger = doc.getElementsByClassName('merger', false)[0];
  const canonicalFor = getNodeText(merger?.getElementsByTagName('a')[0]) || null;

  const bodyText = getNodeText(doc.getElementsByTagName('body')[0] || doc);
  const exists = !bodyText.toLowerCase().includes("couldn't find the tag");

  console.log(`Tag "${tagName}": exists=${exists}, isCanonical=${isCanonical}, category=${category}, canonicalFor=${canonicalFor}`);

  return { isCanonical, exists, category, canonicalFor };
}

function getNodeText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue ?? '';
  return Array.from(node.childNodes ?? [])
    .map(child => getNodeText(child))
    .reduce((acc, text) => acc + text, '');
}