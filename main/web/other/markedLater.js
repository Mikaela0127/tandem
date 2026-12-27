import i18n from 'i18next';
import { ownName } from '../account/ownName';
import { looksSignedOut } from '../account/staleLogin';
import { listOnPage } from '../browse/fetchWorks';
import getUrl from '../requestManager';
import { AO3_USER_AGENT } from '../userAgent';
import { pacedFetch } from '../pacedFetch';
import { Ao3Refusal, refusalOn } from './ao3Answer';

export async function fetchMarkedLater(page) {
  const html = await getUrl(`https://archiveofourown.org/users/${await ownName()}/readings?show=to-read&page=${page}`);
  const { works, hasMore } = listOnPage(html);
  // The list of one reader: to others AO3 sends another page.
  if (!works.length && looksSignedOut(html)) throw new Error(i18n.t('screen_read_later_error_not_logged_in'));
  return { works, hasMore };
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

    //Fuck DOM parsing, this is easier. Imma do more of that since it works so much better
    const html = await pageResponse.text();

    const formMatch = html.match(
      /action="([^"]*\/mark_for_later[^"]*)"/
    );
    if (!formMatch) {
      throw new Error('Mark for later form not found');
    }

    const action = formMatch[1];

    const tokenMatch = html.match(
      /name="authenticity_token"\s+value="([^"]+)"/
    );
    if (!tokenMatch) {
      throw new Error('Authenticity token not found');
    }

    const token = tokenMatch[1];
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
    });

    if (!response.ok) {
      throw new Error(
        `Failed to mark for later: ${response.status} ${response.statusText}`
      );
    }
    // A suspended reader is led to a page that says so, and that page is ok as well.
    const refusal = refusalOn(await response.text());
    if (refusal) throw refusal;

    console.log('Marked for later successfully!');
    return true;

  } catch (error) {
    if (!(error instanceof Ao3Refusal)) console.error('Error marking for later:', error);
    throw error;
  }
}