import ky from 'ky';
import getUrl from '../requestManager';
import { ao3Pacer, RateLimitedError } from '../ao3Pace';
import { forLog, hideFromLog } from '../hideFromLog';
import { noticeUnlessShown, showPauseNotice } from '../pauseNotice';
import { AO3_USER_AGENT } from '../userAgent';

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

export async function fetchKudoAuthenticityToken(workId) {
  try {
    let html = await getUrl(`https://archiveofourown.org/works/${workId}?view_adult=true`);
    html = html.replace("<br \\>", '');

    const doc = new DomParser().parseFromString(html, "text/html");
    const kudoForm = doc.getElementById("new_kudo");

    if (!kudoForm) {
      throw new Error("Kudo form not found on the page");
    }

    // Find the authenticity token input within the form
    const tokenInput = kudoForm.childNodes[0];

    if (!tokenInput) {
      throw new Error("Authenticity token not found in kudo form");
    }

    return tokenInput.getAttribute('value');

  } catch (e) {
    console.error("An error occurred while running fetchKudoAuthenticityToken", forLog(e));
    throw e; // Re-throw to allow caller to handle
  }
}
