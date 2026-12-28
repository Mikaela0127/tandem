import ky from 'ky';
import i18n from 'i18next';
import getUrl from '../requestManager';
import { ao3Pacer, RateLimitedError } from '../ao3Pace';
import { forLog, hideFromLog } from '../hideFromLog';
import { Ao3Refusal, errorOn, wordsOf } from '../other/ao3Answer';
import { noticeUnlessShown, showPauseNotice } from '../pauseNotice';
import { AO3_USER_AGENT } from '../userAgent';
import { looksSignedIn, looksSignedOut } from './staleLogin';

let DomParser = require('react-native-html-parser').DOMParser;

export async function fetchLoginAuthenticityToken() {
  try {
    const url = "https://archiveofourown.org/users/login";
    // The same User-Agent as the login form post that follows.
    let html = await ao3Pacer.run(
      () => ky.get(url, { retry: { limit: 0 }, headers: { 'User-Agent': AO3_USER_AGENT } }).text(),
      { url, onBlocked: showPauseNotice },
    );
    html = html.replace("<br \\>", ''); //Before you ask, no. I don't know. I don't need them anyway. /shrug
    if (html.includes("You are already logged in to an account. Please log out and try again.")) {
      throw "already logged in.";
    }
    return new DomParser().parseFromString(html, "text/html")
      .getElementById("new_user") //Get the form
      .childNodes[0].getAttribute('value') //Get the hidden element and it's value
  } catch (e) {
    hideFromLog(e);
    console.error("An error occurred while running fetchLoginAuthenticityToken", forLog(e));
    if (e instanceof RateLimitedError) noticeUnlessShown(e);
    throw e;
  }
}

// The page for logging in. The small form on every page of a guest has another id.
const LOGIN_PAGE = /<div id="loginform"/;
// What AO3 says, where the comments would stand, to a reader whom the author has blocked. To others it can say there
// that the work takes no comments.
const BLOCKED = /<p class="notice">[^<]*\bblocked\b[^<]*<\/p>/;

// Why AO3's page has no form for kudos. Guests may leave some, too: that nobody is logged in is the reason only where
// AO3 asks for the login itself.
function whyNoForm(html) {
  if (LOGIN_PAGE.test(html)) return new Ao3Refusal(i18n.t('ao3_log_in_first'));
  const words = errorOn(html);
  if (words) return new Ao3Refusal(words);
  // The form has its place at the end of a work's page. AO3 takes ids out of what authors write: the last one is its own.
  const end = html.lastIndexOf('id="feedback"');
  if (end < 0) return new Error('Kudo form not found on the page');
  const blocked = BLOCKED.exec(html.slice(end));
  if (blocked) return new Ao3Refusal(wordsOf(new DomParser().parseFromString(blocked[0], 'text/html').documentElement));
  // It is mostly the reader's own work. The page does not say so.
  return new Ao3Refusal(i18n.t('screen_work_toast_kudo_refused'));
}

// Whether AO3 has no such work any more. The network that the phone is in can answer with the same status, and of a page
// in the WebView nothing but the status is known.
async function isGone(response) {
  if (response?.status !== 404) return false;
  const html = await response.text?.().catch(() => '');
  return Boolean(html?.includes('id="main"'));
}

/**
 * @param {object} [options]
 * @param {boolean} [options.asMember] - Only from a page for a reader who is logged in. Any other is an error.
 */
export async function fetchKudoAuthenticityToken(workId, { asMember = false } = {}) {
  try {
    let html = await getUrl(`https://archiveofourown.org/works/${workId}?view_adult=true`);
    // The session can have run out without the phone's knowing. What tells stands above all that an author can write.
    const top = html.split('id="main"', 1)[0];
    if (asMember && !looksSignedIn(top)) {
      if (looksSignedOut(top)) throw new Ao3Refusal(i18n.t('ao3_log_in_first'));
      throw new Error('The page of the work is not one for a reader who is logged in');
    }
    html = html.replace("<br \\>", '');

    const doc = new DomParser().parseFromString(html, "text/html");
    const kudoForm = doc.getElementById("new_kudo");

    if (!kudoForm) {
      throw whyNoForm(html);
    }

    // Find the authenticity token input within the form
    const tokenInput = kudoForm.childNodes[0];

    if (!tokenInput) {
      throw new Error("Authenticity token not found in kudo form");
    }

    return tokenInput.getAttribute('value');

  } catch (e) {
    const error = (await isGone(e?.response)) ? new Ao3Refusal(i18n.t('screen_work_not_found')) : e;
    if (!(error instanceof Ao3Refusal)) {
      console.error("An error occurred while running fetchKudoAuthenticityToken", forLog(error));
    }
    throw error; // Re-throw to allow caller to handle
  }
}
