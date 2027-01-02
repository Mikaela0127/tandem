import { fetchKudoAuthenticityToken } from '../account/fetchAuthenticityToken';
import { getCredsToken, getLastLogin } from '../../storage/Credentials';
import { AO3_USER_AGENT } from '../userAgent';
import { pacedFetch } from '../pacedFetch';
import { Ao3Refusal, errorOn, evenAtLimit, isPageOf, noticeIn } from './ao3Answer';
import { forLog } from '../hideFromLog';

// AO3 says what has become of kudos under the text, at the anchor it leads to (kudos_controller.rb). Only the part
// from there on is AO3's: the text above it can be long, and hold such words and boxes as well.
const atKudos = html => {
  const start = html.lastIndexOf('id="kudos_message"');
  return start < 0 ? '' : html.slice(start);
};

// AO3 counts the kudos of a reader who is logged in by the account, and those of guests by their network (kudo.rb).
export const isLoggedIn = async () => Boolean(await getLastLogin());

/**
 * @param {object} [options]
 * @param {boolean} [options.asMember] - Send nothing unless AO3 shows the work to a reader who is logged in. In another
 *   network it would count the kudos of a guest a second time, and nobody can take them back.
 * @returns {Promise<'sent'|'before'|'given'|false>} `'before'` if this reader has left kudos on the work already,
 *   `'given'` if AO3 does not say whether these are the first, false if the answer is no page of the work. AO3's other
 *   refusals are thrown (Ao3Refusal).
 */
export default async function sendKudo(workId, { asMember = false } = {}) {
  try {
    // Nor from anyone who has logged in on this phone: once AO3 has ended the login, it would take them without a name.
    const authenticityToken = await fetchKudoAuthenticityToken(workId, { asMember: asMember || (await isLoggedIn()) });

    // Prepare the form data
    const formData = new FormData();
    formData.append('authenticity_token', authenticityToken);
    formData.append('kudo[commentable_id]', workId);
    formData.append('kudo[commentable_type]', 'Work');
    formData.append('commit', 'Kudos ♥');

    // Send the kudos request
    const token = await getCredsToken();
    const response = await pacedFetch('https://archiveofourown.org/kudos', {
      method: 'POST',
      body: formData,
      credentials: 'include',
      headers: {
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Accept-Encoding': 'gzip, deflate',
        Referer: `https://archiveofourown.org/works/${workId}`,
        'User-Agent': AO3_USER_AGENT,
        // iOS adds this to the stored cookies: without a token it would spoil the session among them.
        ...(token && { Cookie: `user_credentials=1; _otwarchive_session=${token}` }),
      },
    }).catch(evenAtLimit(url => isPageOf(workId, url)));

    if (!response.ok) {
      // The error is that of the page after the kudos: AO3 leads there once it has them.
      if (isPageOf(workId, response.url)) return 'given';
      throw new Error(
        `Failed to send kudos: ${response.status} ${response.statusText}`,
      );
    }

    const html = await response.text();
    const answer = atKudos(html);
    const thanked = noticeIn(answer, 'kudos_notice') !== '';
    const against = thanked ? '' : noticeIn(answer, 'kudos_error') || errorOn(html);
    if (/already left kudos/i.test(against)) return 'before';
    if (against) throw new Ao3Refusal(against);
    // Some pages of the work have no room for the notice, such as the one that asks before a work for adults, and its
    // limit on requests can keep the page back.
    if (thanked || isPageOf(workId, response.url)) {
      console.log('Kudos sent successfully!');
      return thanked ? 'sent' : 'given';
    }

    console.warn('Kudos request completed but success unclear', response.status);
    return false;
  } catch (error) {
    if (!(error instanceof Ao3Refusal)) console.error('Error sending kudos:', forLog(error));
    throw error;
  }
}
