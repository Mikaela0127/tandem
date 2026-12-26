// The search page of the last words, for the way back from a list that it opened: the same
// results at the same place, and AO3 is not asked again. In memory only.
import { loginStamp } from '../web/account/login';
import { sessionStamp } from '../web/account/staleLogin';

const KEPT_FOR_MS = 10 * 60 * 1000;

let last = null;

// AO3 finds more for a reader who is signed in.
const reader = () => `${loginStamp()} ${sessionStamp()}`;

/**
 * A page for these words, in place of the one before. The search page writes into it what it
 * has: `found` by section, `works` (AO3's answer to come) and `place`, how far down it is.
 */
export function newPage(words) {
  last = { words, at: Date.now(), reader: reader(), found: {}, works: undefined, place: 0 };
  return last;
}

/** The page of these words, or null: also after a while, and after a login or logout. */
export function pageLeft(words) {
  if (last?.words !== words || last.reader !== reader()) return null;
  const age = Date.now() - last.at;
  return age >= 0 && age < KEPT_FOR_MS ? last : null;
}
