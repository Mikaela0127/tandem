// What AO3 says in the page that answers a bookmark, kudos or a mark for later. A refusal comes with a page like
// any other, and with status 200: only the words on it tell that nothing was done.
import i18n from 'i18next';
import { looksSignedOut } from '../account/staleLogin';
import { RateLimitedError } from '../ao3Pace';

let DomParser = require('react-native-html-parser').DOMParser;

/** AO3 has said no. The message is for the reader: in AO3's words, or in those of the app. */
export class Ao3Refusal extends Error {
  constructor(message) {
    super(message);
    this.name = 'Ao3Refusal';
  }
}

/**
 * For the `catch` of a request that does something: AO3 leads on to a page once it is done, and its limit on requests
 * can fall on that page. `isDone` tells by the address there. It is then an answer like any other, without a word on it.
 */
export const evenAtLimit = isDone => error => {
  if (error instanceof RateLimitedError && isDone(error.landedOn)) return { ok: true, url: error.landedOn, text: async () => '' };
  throw error;
};

/** Whether an address is that of the work, or of a chapter in it: AO3 leads back there from what is done to a work. */
export const isPageOf = (workId, url) => new RegExp(`/works/${workId}(?:/chapters/\\d+)?(?:[?#]|$)`).test(url ?? '');

/** What an element says, on one line. */
export const wordsOf = element => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * What the first notice of a kind (`error`, `kudos_notice`) in a part of a page says, or ''. The notice is cut out
 * as text and parsed alone: the page around it can be a whole work, which takes seconds.
 */
export function noticeIn(html, kind) {
  const box = new RegExp(`<div[^>]*\\sclass="flash ${kind}"[^>]*>[\\s\\S]*?</div>`).exec(html);
  return box ? wordsOf(new DomParser().parseFromString(box[0], 'text/html')?.documentElement) : '';
}

// The layout of every page of AO3 has its notices first, and always an empty one after them. What follows can be a
// work, and its author may have made such a box as well.
function noticesOn(html) {
  const start = html.indexOf('id="main"');
  const end = html.indexOf('<div class="flash"></div>', start);
  return start < 0 || end < 0 ? '' : html.slice(start, end);
}

/** What AO3 has to say against something, at the top of the page it leads to, or ''. */
export const errorOn = html => noticeIn(noticesOn(html), 'error');
/** What it has done, as it says in the same place, or ''. */
export const noticeOn = html => noticeIn(noticesOn(html), 'notice');

/** Why AO3 has not done what only an account can do, or null where its page does not say. */
export function refusalOn(html) {
  if (looksSignedOut(html)) return new Ao3Refusal(i18n.t('ao3_log_in_first'));
  const words = errorOn(html);
  return words ? new Ao3Refusal(words) : null;
}
