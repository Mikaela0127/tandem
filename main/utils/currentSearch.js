// The search on show, kept for the run of the app: one form, from which the list on Browse, the
// line of its conditions, the search box and the round button are drawn, and a draft of it in
// the filter form.
import { useSyncExternalStore } from 'react';
import { Alert, Keyboard } from 'react-native';
import i18n from 'i18next';
import { getTempPreset, setTempPreset } from '../storage/jsonSearches';
import { RateLimitedError } from '../web/ao3Pace';
import { checkTagCanonical } from '../web/other/tagUtils';
import { EMPTY_FORM, normalizeForm, searchesFor, tagForm, tagList, typedAfter, withTypedTags } from './searchForm';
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
 * Searches for a tag: its own page of works where AO3 has one, which it is asked for first. That of
 * a synonym is the page of its main tag, as on AO3: a search for the synonym finds only the works
 * with this very wording. If AO3 cannot be asked, the reader stays and is told, and the next tap
 * asks again.
 * `wanted`: whether the reader still waits for the works once AO3 has answered.
 */
export async function runTagSearch(tag, { typed, wanted = () => true, number = takeNumber() } = {}) {
  let page;
  let failure;
  try {
    const { isCanonical, canonicalFor } = (await checkTagCanonical(tag)) ?? {};
    page = isCanonical ? tag : canonicalFor;
  } catch (error) {
    // A 404 is an answer: AO3 has no such tag. No other failure says anything about the tag.
    if (error?.response?.status !== 404) failure = error;
  }
  if (number !== newest) return false;
  const waitedFor = wanted();
  if (waitedFor && !failure) {
    return runSearch({ ...tagForm(page ? { page } : { included: [tag] }), typed }, { number });
  }
  // A condition was taken away just before: its search has still to come.
  if (search.waiting) show(search.form, number, draft);
  if (waitedFor) {
    const why =
      failure instanceof RateLimitedError
        ? i18n.t('ao3_rate_limited_body', { minutes: Math.max(1, Math.ceil((failure.retryAt - Date.now()) / 60000)) })
        : '';
    // No toast: the tags of a card stand in a dialog, which would cover it.
    Alert.alert(i18n.t('global_search_failed', { section: tag }), why, [{ text: i18n.t('general_ok') }]);
  }
  return false;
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
  // Not `form`: its tag may have moved meanwhile.
  removal = setTimeout(() => show(search.form, number, draft), REMOVAL_WAIT_MS);
}

/**
 * AO3 has made the tag `from` a synonym of `to`: the search and the form go on with that one. Without `to` it is no
 * main tag any more, and they ask for it by its name. This is no new search, the works are on their way already.
 */
export function moveTag(from, to) {
  const moved = form => {
    if (form.canonicalTagName !== from) return form;
    if (to) return { ...form, canonicalTagName: to };
    // The first one: the words of the search box go with that (typedAfter).
    return { ...form, canonicalTagName: null, additionalTags: tagList([from, ...form.additionalTags]) };
  };
  const form = moved(search.form);
  if (form !== search.form) setTempPreset({ timestamp: Date.now(), preset: form });
  change({ ...search, form }, { ...draft, form: moved(draft.form) });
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
