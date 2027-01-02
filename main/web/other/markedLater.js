import i18n from 'i18next';
import { ownName } from '../account/ownName';
import { looksSignedOut } from '../account/staleLogin';
import { listOnPage } from '../browse/fetchWorks';
import getUrl from '../requestManager';
import { AO3_USER_AGENT } from '../userAgent';
import { isCFChallenge, refusalKind } from '../cloudflare';
import { pacedFetch } from '../pacedFetch';
import { Ao3Refusal, evenAtLimit, isPageOf, noticeOn, refusalOn } from './ao3Answer';
import { forLog } from '../hideFromLog';

let DomParser = require('react-native-html-parser').DOMParser;

export async function fetchMarkedLater(page) {
  const html = await getUrl(`https://archiveofourown.org/users/${await ownName()}/readings?show=to-read&page=${page}`);
  const { works, hasMore } = listOnPage(html);
  // The list of one reader: to others AO3 sends another page.
  if (!works.length && looksSignedOut(html)) throw new Error(i18n.t('screen_read_later_error_not_logged_in'));
  return { works, hasMore };
}

// AO3's form that does this to this work (works_helper.rb, button_to), or null. It is cut out as text and parsed alone:
// the page around it can be a whole work, which takes seconds.
function formTo(html, workId, action) {
  const start = html.search(new RegExp(`<form\\b[^>]*\\saction="/works/${workId}/${action}["?]`));
  const end = start < 0 ? -1 : html.indexOf('</form>', start);
  if (end < 0) return null;
  const doc = new DomParser().parseFromString(html.slice(start, end + '</form>'.length), 'text/html');
  return doc?.getElementsByTagName('form')[0] ?? null;
}

// Cloudflare, or the network that the phone is in, can answer in the place of AO3, with any status.
const isFromAo3 = html => html.includes('id="main"');

// Why there is no form to send, from the answer that came for the page of the work.
async function whyNoForm({ ok, status, headers }, html, workId) {
  const fromAo3 = isFromAo3(html);
  if (!fromAo3) {
    // The body has been read already.
    const kind = await refusalKind({ status, headers, text: async () => html });
    if (kind === 'cloudflare' || isCFChallenge(html)) return new Ao3Refusal(i18n.t('ao3_block_title'));
  }
  // Before the look at the login: a page that tells of an error can seem signed out to everybody.
  if (fromAo3 && status === 404) return new Ao3Refusal(i18n.t('screen_work_not_found'));
  if (!ok) return new Error(`No page of the work, status: ${status}`);
  if (!fromAo3) return new Error(i18n.t('ao3_page_unknown'));

  const refusal = refusalOn(html);
  if (refusal) return refusal;
  // A work that is marked has "Mark as Read" in its place (_work_header_navigation.html.erb).
  if (formTo(html, workId, 'mark_as_read')) {
    return new Ao3Refusal(i18n.t('component_quick_actions_toast_mark_later_exists'));
  }
  return new Error('Mark for later form not found');
}

export async function markForLater(work) {
  try {
    const workId = work.id;
    const url = `https://archiveofourown.org/works/${workId}`;

    const pageResponse = await pacedFetch(`${url}?view_adult=true`, {
      credentials: 'include',
      headers: {
        'User-Agent': AO3_USER_AGENT,
      }
    });

    const html = await pageResponse.text();

    const form = formTo(html, workId, 'mark_for_later');
    if (!form) throw await whyNoForm(pageResponse, html, workId);

    const action = form.getAttribute('action');

    // Rails can give each form a token of its own.
    const token = Array.from(form.getElementsByTagName('input'))
      .find(input => input.getAttribute('name') === 'authenticity_token')
      ?.getAttribute('value');
    if (!token) {
      throw new Error('Authenticity token not found');
    }

    const markUrl = `https://archiveofourown.org${action}`;

    const formData = new FormData();
    formData.append('authenticity_token', token);
    formData.append('_method', 'patch');

    const response = await pacedFetch(markUrl, {
      method: 'POST',
      body: formData,
      credentials: 'include',
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Referer': url,
        'User-Agent': AO3_USER_AGENT,
      }
    }).catch(evenAtLimit(address => isPageOf(workId, address)));

    if (!response.ok) {
      // The error is that of the page after the mark: AO3 leads there once the work has it.
      if (isPageOf(workId, response.url)) return true;
      throw new Error(
        `Failed to mark for later: ${response.status} ${response.statusText}`
      );
    }
    // A suspended reader is led to a page that says so, and that page is ok as well.
    const answer = await response.text();
    const refusal = refusalOn(answer);
    if (refusal) throw refusal;
    // AO3 leads back to the work, or says on another page what it has done. A page that came in place of AO3's can have
    // the address of the request itself.
    if (!isPageOf(workId, response.url) && !noticeOn(answer)) {
      throw new Error(isFromAo3(answer) ? 'No page of the work after a mark for later' : i18n.t('ao3_page_unknown'));
    }

    console.log('Marked for later successfully!');
    return true;

  } catch (error) {
    if (!(error instanceof Ao3Refusal)) console.error('Error marking for later:', forLog(error));
    throw error;
  }
}