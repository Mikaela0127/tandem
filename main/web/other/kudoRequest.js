import { fetchKudoAuthenticityToken } from '../account/fetchAuthenticityToken';
import { getCredsToken } from '../../storage/Credentials';
import { AO3_USER_AGENT } from '../userAgent';
import { pacedFetch } from '../pacedFetch';

export default async function sendKudo(workId) {
  try {
    // Get the authenticity token
    const authenticityToken = await fetchKudoAuthenticityToken(workId);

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
    });

    if (!response.ok) {
      throw new Error(
        `Failed to send kudos: ${response.status} ${response.statusText}`,
      );
    }

    // Check if kudos was successful by examining the response
    // AO3 typically redirects back to the work page after successful kudos
    if (response.url.includes(`/works/${workId}`)) {
      console.log('Kudos sent successfully!');
      return true;
    }

    const responseText = await response.text();
    if (
      responseText.includes('Thank you for leaving kudos!') ||
      responseText.includes('already left kudos')
    ) {
      console.log('Kudos processed (may have already been given)');
      return true;
    }

    console.warn('Kudos request completed but success unclear', response.status);
    return false;
  } catch (error) {
    console.error('Error sending kudos:', error);
    throw error;
  }
}
