import i18n from 'i18next';
import { ownName } from '../account/ownName';
import { listOnPage } from '../browse/fetchWorks';
import getUrl from '../requestManager';
import { RateLimitedError } from '../ao3Pace';
import { AO3_USER_AGENT } from '../userAgent';
import { pacedFetch } from '../pacedFetch';
import { Ao3Refusal, refusalOn, wordsOf } from './ao3Answer';
import { forLog } from '../hideFromLog';

let DomParser = require('react-native-html-parser').DOMParser;

export async function fetchBookmarks(page, username, pseud, noWebview = false) {
  const resolvedUsername = username || await ownName();
  const who = pseud ? `${resolvedUsername}/pseuds/${encodeURIComponent(pseud)}` : resolvedUsername;
  const url = `https://archiveofourown.org/users/${who}/bookmarks?page=${page}`;
  const { works, hasMore } = listOnPage(await getUrl(url, noWebview), 'bookmark blurb');
  return { works, hasMore };
}

// The form AO3's "Create" button sends. `isPrivate`: a private bookmark is seen
// only by its owner; a public one is listed on the reader's profile and the work's
// bookmarks page.
export function bookmarkFormFields(token, pseudId, { isPrivate = true } = {}) {
  return [
    ['authenticity_token', token],
    ['bookmark[pseud_id]', pseudId],
    ['bookmark[private]', isPrivate ? '1' : '0'],
    ['bookmark[rec]', '0'],
    ['commit', 'Create'],
  ];
}

const marked = select => {
  const options = Array.from(select.getElementsByTagName('option'));
  return options.find(option => option.hasAttribute('selected')) ?? options[0];
};

// AO3's own form for a bookmark (_bookmark_form.html.erb): its token, and the pseud that makes the bookmark.
// Who has several gets a <select>, in which AO3 has marked the usual one; without a mark the first one counts,
// as in a browser. Null where the page has no such form.
function bookmarkForm(html) {
  const doc = new DomParser().parseFromString(html, 'text/html');
  for (const form of Array.from(doc?.getElementsByTagName('form') ?? [])) {
    const named = (tag, name) => Array.from(form.getElementsByTagName(tag)).find(el => el.getAttribute('name') === name);
    const choice = named('select', 'bookmark[pseud_id]');
    const pseud = choice ? marked(choice) : named('input', 'bookmark[pseud_id]');
    const token = named('input', 'authenticity_token')?.getAttribute('value');
    const pseudId = pseud?.getAttribute('value');
    if (token && pseudId) return { token, pseudId };
  }
  return null;
}

// Why there is no bookmark, from the page that came instead of it. AO3 shows the form again, with its reasons in a box
// above it (bookmarks_controller.rb), or leads elsewhere. A page without a reason is no success either.
function whyNot(html) {
  const doc = new DomParser().parseFromString(html, 'text/html');
  const reasons = Array.from(doc?.getElementById('error')?.getElementsByTagName('li') ?? [], wordsOf).filter(Boolean);
  if (reasons.some(reason => /already bookmarked/i.test(reason))) {
    return new Ao3Refusal(i18n.t('component_quick_actions_toast_bookmark_exists'));
  }
  if (reasons.length > 0) return new Ao3Refusal(reasons.join('\n'));
  const fromAo3 = doc?.getElementById('main');
  return refusalOn(html) ?? new Error(i18n.t(fromAo3 ? 'component_quick_actions_toast_bookmark_failed_sub' : 'ao3_page_unknown'));
}

// AO3 goes on to the bookmark that it has made.
const MADE = /\/bookmarks\/\d+(?:[?#]|$)/;

// The reader chooses public or private before this is called
// (askBookmarkVisibility); a caller that does not say gets a private bookmark.
export async function bookmark(work, { isPrivate = true } = {}) {
  try {
    const workId = work.id;
    const url = `https://archiveofourown.org/works/${workId}/bookmarks/new`;
    const userAgent = AO3_USER_AGENT;

    const pageResponse = await pacedFetch(url, {
      credentials: 'include',
      headers: { 'User-Agent': userAgent }
    });

    if (!pageResponse.ok) throw new Error(`No form for a bookmark, status: ${pageResponse.status}`);
    const html = await pageResponse.text();
    const form = bookmarkForm(html);
    if (!form) throw whyNot(html);

    const formData = new FormData();
    for (const [name, value] of bookmarkFormFields(form.token, form.pseudId, { isPrivate })) {
      formData.append(name, value);
    }

    const postResponse = await pacedFetch(`https://archiveofourown.org/works/${workId}/bookmarks`, {
      method: 'POST',
      body: formData,
      credentials: 'include',
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Referer': url,
        'User-Agent': userAgent,
      }
    }).catch(error => {
      if (error instanceof RateLimitedError && MADE.test(error.landedOn ?? '')) return { url: error.landedOn };
      throw error;
    });

    if (MADE.test(postResponse.url)) {
      console.log('Bookmarked successfully!');
      return true;
    }
    if (!postResponse.ok) throw new Error(`Post failed with status: ${postResponse.status}`);
    throw whyNot(await postResponse.text());

  } catch (error) {
    if (!(error instanceof Ao3Refusal)) console.error('Error bookmarking:', forLog(error));
    throw error;
  }
}
