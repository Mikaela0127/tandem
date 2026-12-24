// Tells Cloudflare's answers from AO3's own. AO3 answers 503 when it is overloaded and
// 403 when it refuses a page; Cloudflare, in front of it, uses the same two for its bot
// checks. Only Cloudflare's own marks count, so a busy AO3 is not taken for a check.

export function isCFChallenge(html) {
  return html.includes('_cf_chl_opt');
}

// Cloudflare's "you have been blocked" page, which has no check to pass.
const BLOCK_PAGE = /cf-error-details|Attention Required! \| Cloudflare/;

// Sent by Cloudflare alone, for a server it cannot reach or for a request it takes for a
// bot (525, and 418 through Tor, have been seen for the latter). The answer does not say
// which: only a try in the WebView does.
const UNCLEAR_STATUSES = [418, 520, 522, 525];

// What a refused request (a ky HTTPError's response) means: 'cloudflare' for a bot check
// or a block, 'unclear' for a status that may be one, or null for anything else.
export async function refusalKind(response) {
  const status = response?.status;
  if (UNCLEAR_STATUSES.includes(status)) return 'unclear';
  if (status !== 403 && status !== 503) return null;
  if (response.headers?.get?.('cf-mitigated') === 'challenge') return 'cloudflare';
  let html;
  try {
    html = await response.text();
  } catch {
    return null;
  }
  const marked = isCFChallenge(html) || (status === 403 && BLOCK_PAGE.test(html));
  return marked ? 'cloudflare' : null;
}
