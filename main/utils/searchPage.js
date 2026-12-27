// The search page of the last words, for the way back from a list that it opened: the same
// results at the same place, and AO3 is not asked again. In memory only.
import { loginStamp } from '../web/account/login';
import { sessionStamp } from '../web/account/staleLogin';

const KEPT_FOR_MS = 10 * 60 * 1000;

let last = null;

/** When and for whom AO3 is asked: it finds more for a reader who is signed in. */
export const askedNow = () => ({ at: Date.now(), reader: `${loginStamp()} ${sessionStamp()}` });

/** Whether what AO3 answered then still stands: for a while, and until a login or logout. */
export const stillStands = asked => {
  const age = Date.now() - asked.at;
  return age >= 0 && age < KEPT_FOR_MS && asked.reader === askedNow().reader;
};

/**
 * A page for these words, in place of the one before. The search page writes into it what it
 * has: `found` by section, `works` (AO3's answer to come) and `place`, how far down it is.
 */
export function newPage(words) {
  last = { words, asked: askedNow(), found: {}, works: undefined, place: 0 };
  return last;
}

/** The page of these words, or null: also where it does not stand any more. */
export const pageLeft = words => (last?.words === words && stillStands(last.asked) ? last : null);
