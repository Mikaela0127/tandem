// The search on show, kept for the run of the app: one form, from which the list on Browse, the
// line of its conditions, the search box and the round button are drawn, and a draft of it in
// the filter form.
import { useSyncExternalStore } from 'react';
import { Keyboard } from 'react-native';
import { getTempPreset, setTempPreset } from '../storage/jsonSearches';
import { checkTagCanonical } from '../web/other/tagUtils';
import { EMPTY_FORM, normalizeForm, searchesFor, tagForm, typedAfter, withTypedTags } from './searchForm';
import { IS_TABLET } from './tablet';

// How long the reader can take away further conditions before AO3 is asked again.
const REMOVAL_WAIT_MS = 800;

// `number` tells one search from the next. `waiting`: a condition was taken away, and the list
// still shows the works from before. `ready`: a tablet starts with its last search, once read.
const nothing = () => ({ form: normalizeForm(), number: 0, waiting: false, ready: !IS_TABLET });
let search = nothing();
// `typing`: what stands in the tag fields of the filter form and is no tag yet, by field.
let draft = { form: search.form, typing: {} };

const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const change = (nextSearch, nextDraft = draft) => {
  search = nextSearch;
  draft = nextDraft;
  listeners.forEach(listener => listener());
};

export const useSearch = () => useSyncExternalStore(subscribe, () => search);
export const useDraft = () => useSyncExternalStore(subscribe, () => draft);

/**
 * Before a field of the filter form goes: gone with the focus, Android would give that to the
 * search box above, which opens the search page.
 */
export const leaveField = () => Keyboard.dismiss();

let newest = 0;
let removal;
let handedOver;

/**
 * Each start of a search takes a number at the tap. Only the newest may run, and a removal that
 * still waits does not run any more. Whatever was being typed ends: the keyboard would cover the
 * works, and see leaveField.
 */
export const takeNumber = () => {
  leaveField();
  clearTimeout(removal);
  newest += 1;
  return newest;
};

const show = (form, number, nextDraft, firstPage) => {
  handedOver = firstPage;
  setTempPreset({ timestamp: Date.now(), preset: form });
  change({ form, number, waiting: false, ready: true }, nextDraft);
};

/**
 * Searches for exactly what this form asks for. `firstPage`: its first works, where the search
 * page has them already. False when a newer search has started meanwhile.
 */
export function runSearch(stored, { number = takeNumber(), firstPage } = {}) {
  if (number !== newest) return false;
  const form = normalizeForm(stored);
  show(form, number, { form, typing: {} }, firstPage);
  return true;
}

/**
 * Searches for a tag: its own page of works where AO3 has one, which it is asked for first.
 * `wanted`: whether the reader still waits for the works once AO3 has answered.
 */
export async function runTagSearch(tag, { typed, wanted = () => true, number = takeNumber() } = {}) {
  let canonical = false;
  try {
    canonical = !!(await checkTagCanonical(tag))?.isCanonical;
  } catch (error) {
    console.warn('checkTagCanonical failed, treating tag as additional:', error);
  }
  if (number === newest && !wanted()) {
    // A condition was taken away just before: its search has still to come.
    if (search.waiting) show(search.form, number, draft);
    return false;
  }
  return runSearch({ ...tagForm(canonical ? { page: tag } : { included: [tag] }), typed }, { number });
}

/** The works handed over with the present search, once. */
export const takeFirstPage = () => {
  const firstPage = handedOver;
  handedOver = undefined;
  return firstPage;
};

/** Takes one condition (see searchConditions) away at once. The list follows a moment later. */
export function removeCondition({ remove }) {
  const number = takeNumber();
  const without = remove(search.form);
  const form = { ...without, typed: typedAfter(search.form, without) };
  change({ ...search, form, waiting: true }, { ...draft, form: remove(draft.form) });
  removal = setTimeout(() => show(form, number, draft), REMOVAL_WAIT_MS);
}

/** Empties the search and the filter form. */
export function clearSearch() {
  if (searchesFor(search.form) || search.waiting) {
    runSearch(EMPTY_FORM);
  } else {
    // A tag that is still being looked up comes no more.
    takeNumber();
    loadDraft(EMPTY_FORM);
  }
}

/**
 * At the start of the app, which can find this module as the run before left it: after a backup
 * was restored, Android starts only the app's screen anew.
 */
export function forgetSearch() {
  takeNumber();
  takeFirstPage();
  const empty = nothing();
  change(empty, { form: empty.form, typing: {} });
}

/** A tablet starts with its last search, which the form beside the results shows too. */
export async function restoreSearch() {
  if (search.ready) return;
  const last = await getTempPreset();
  // Something else to show by now.
  if (search.ready) return;
  const form = normalizeForm(last?.preset);
  change({ ...search, form, ready: true }, { form, typing: {} });
}

/** An edit in the filter form: the list stays as it is until the reader searches. */
export const editDraft = fields => change(search, { ...draft, form: { ...draft.form, ...fields } });

export const typeTag = (field, text) => change(search, { ...draft, typing: { ...draft.typing, [field]: text } });

/** Fills the filter form anew, with a preset for example. */
export function loadDraft(stored) {
  change(search, { form: normalizeForm(stored), typing: {} });
}

/** Searches for what the filter form says, also for a tag that is typed and not added yet. */
export function searchDraft() {
  const form = withTypedTags(draft.form, draft.typing);
  return runSearch({ ...form, typed: typedAfter(search.form, form) });
}
