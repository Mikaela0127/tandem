// The search form: one object, as storage/jsonSearches keeps it. The list on Browse, its
// conditions, the search box and the filter form are all drawn from it.
import { CHOSE_NOT_TO_WARN } from './warningStatus';

const TEXTS = [
  'anyField', 'title', 'creator', 'date', 'completionStatus', 'crossoverStatus', 'wordCount',
  'language', 'rating', 'hits', 'kudos', 'comments', 'bookmarks',
];
const CHOICES = ['warnings', 'categories', 'excludedRatings', 'excludedWarnings'];
const TAGS = [
  'fandoms', 'characters', 'relationships', 'additionalTags',
  'excludedFandoms', 'excludedCharacters', 'excludedRelationships', 'excludedAdditionalTags',
];

const each = (fields, value) => Object.fromEntries(fields.map(field => [field, value(field)]));

/** Asks for nothing: the newest works, in the order they come in anyway. */
export const EMPTY_FORM = Object.freeze({
  ...each(TEXTS, () => ''),
  ...each(CHOICES, () => []),
  ...each(TAGS, () => []),
  singleChapter: false,
  sortBy: 'revised_at',
  sortDirection: 'desc',
  // The tag whose page of works this is: a canonical one.
  canonicalTagName: null,
  // The words typed in the search box that led to this list. Not a condition.
  typed: '',
});

const text = value => (value ? String(value).trim() : '');

// AO3 allows none of these in the name of a tag.
const COMMAS = /[,，、]/;

/**
 * The tags, `{ id, name }`, of a list of tags or plain texts (as they were stored once), one of
 * each name. A text with commas is several: AO3 itself goes by the plain comma alone, and would
 * look for "甜，虐" as one name, which finds nothing, or excludes nothing without a word.
 */
export const tagList = list => {
  const found = new Map();
  for (const item of Array.isArray(list) ? list : []) {
    const typed = text(typeof item === 'string' ? item : item?.name);
    for (const name of typed.split(COMMAS).map(text)) {
      const key = name.toLowerCase();
      // An id is that of the whole text. Chips are taken away by it: parts must not share it.
      const id = (name === typed ? item?.id : null) ?? `custom-${name}`;
      if (name && !found.has(key)) found.set(key, { id, name });
    }
  }
  return [...found.values()];
};

/** What stands in a tag field: the name being typed, after the last comma, and all `before` it. */
export const typedName = typed => {
  const name = typed.split(COMMAS).pop();
  return { name: name.trimStart(), before: typed.slice(0, typed.length - name.length) };
};

// Keyboards put in curly signs by themselves, and most titles and names have a straight apostrophe.
const straight = words => words.replace(/[‘’]/g, "'");

// Nothing but the reader's typing gives a tag without an id of AO3's to these fields. To the two for additional tags the
// tags of a work come in the same way, and they have AO3's own names.
const TYPED_IN = TAGS.filter(field => !/additionalTags/i.test(field));
// Typed tags were stored with the sign of the keyboard once. It mostly finds nothing, or excludes nothing without a word:
// AO3 looks for the name as it is given. The few tags that have the curly sign themselves are found by picking AO3's suggestion.
const asTypedNow = item => (String(item?.id).startsWith('custom-') ? straight(text(item.name)) : item);

/** A form with every field, from whatever was stored: also by an earlier version, or by none. */
export function normalizeForm(stored) {
  const from = stored ?? {};
  return {
    ...each(TEXTS, field => text(from[field])),
    ...each(CHOICES, field => (Array.isArray(from[field]) ? from[field].filter(Boolean) : [])),
    ...each(TAGS, field => tagList(from[field])),
    ...each(TYPED_IN, field => tagList(Array.isArray(from[field]) ? from[field].map(asTypedNow) : [])),
    // One list for all kinds of tags, before each kind had its own.
    excludedAdditionalTags: tagList(from.excludedAdditionalTags || from.excludedTags),
    singleChapter: !!from.singleChapter,
    sortBy: text(from.sortBy) || EMPTY_FORM.sortBy,
    sortDirection: text(from.sortDirection) || EMPTY_FORM.sortDirection,
    canonicalTagName: text(from.canonicalTagName) || null,
    typed: text(from.typed),
  };
}

/** An empty form plus these tags. `page`: the canonical tag whose page of works it is. */
export const tagForm = ({ page, included, excluded }) =>
  normalizeForm({ canonicalTagName: page, additionalTags: included, excludedAdditionalTags: excluded });

/** The form with the tags that were typed but not added yet: `typing` has them by field. */
export const withTypedTags = (form, typing) =>
  normalizeForm({
    ...form,
    ...Object.fromEntries(
      Object.entries(typing).map(([field, words]) => [field, [...form[field], ...typedTags(words)]]),
    ),
  });

const filled = value => (Array.isArray(value) ? value.length > 0 : !!value);

/** Whether a stored form asks for anything: more than the order works come in anyway. */
export const searchesFor = stored =>
  Object.entries(normalizeForm(stored)).some(
    ([field, value]) => field !== 'typed' && filled(value) && value !== EMPTY_FORM[field],
  );

/**
 * The words of the search box after a change of the form they led to: they go with what they
 * brought, which is the words themselves or a tag.
 */
export function typedAfter(before, after) {
  const { typed } = before;
  const brought =
    before.canonicalTagName ?? (before.anyField === typed ? typed : before.additionalTags[0]?.name);
  const kept = [after.canonicalTagName, after.anyField, ...after.additionalTags.map(tag => tag.name)];
  return searchesFor(after) && (!brought || kept.includes(brought)) ? typed : '';
}

/** The tags of a text as it was typed. A tag that was chosen has AO3's own name, which can have either sign. */
export const typedTags = words => tagList([straight(words ?? '')]);

/** Whether a text names a day that exists, as in 2023-01-31. */
const isDay = text => {
  const [, year, month, day] = text.match(/^(\d{4})-(\d\d)-(\d\d)$/) ?? [];
  // 2023-02-30 becomes a day in March.
  return !!year && new Date(Date.UTC(year, month - 1, day)).toISOString().startsWith(text);
};

/**
 * What the date of the form asks AO3 for. "Date Updated" there is for how long ago ("< 2 weeks
 * ago"). Days, as in ">2023-01-01" or "2023-01-01 - 2023-06-30", have two fields of their own,
 * which count the day itself too. A day alone is that day, and a range the wrong way round is the
 * same range. All else goes out as typed, also a day that does not exist: as a day, AO3 would
 * leave out the condition without a word.
 */
function dateConditions(date) {
  const [sign] = date.match(/^[<>]?/);
  const days = sign ? [date.slice(1).trim()] : date.split(/\s*-\s*(?=\d{4}-\d\d-\d\d$)/);
  if (!days.every(isDay)) return { 'work_search[revised_at]': date };
  days.sort();
  return {
    'work_search[date_from]': sign === '<' ? '' : days[0],
    'work_search[date_to]': sign === '>' ? '' : days[days.length - 1],
  };
}

// Excluded tags are looked up by name, and AO3 shows this one warning under another name than its own.
// It has no tag of the name on show: the works would stay in the list without a word.
const ownName = name => (name === CHOSE_NOT_TO_WARN ? 'Choose Not To Use Archive Warnings' : name);

/**
 * What AO3 is asked for: the conditions in the order they are sent, and the canonical tag whose
 * page they are for, or null for a search. An empty form has no conditions, not even an order:
 * AO3 has its newest works as one page. Those after it come from a search for all works.
 */
export function toSearch(stored, page = 1) {
  const form = normalizeForm(stored);
  const names = items => items.map(item => item.name).join(',');
  const conditions = {
    // Only straight quotation marks make a phrase. A single one, as while the words are being
    // typed, AO3 refuses.
    'work_search[query]': straight(form.anyField).replace(/“([^“”]*)”/g, '"$1"'),
    // AO3 looks for each word of these two by itself, so there is no phrase in them.
    'work_search[title]': straight(form.title),
    'work_search[creators]': straight(form.creator),
    ...dateConditions(form.date),
    'work_search[complete]': form.completionStatus,
    'work_search[crossover]': form.crossoverStatus,
    'work_search[single_chapter]': form.singleChapter ? '1' : '',
    'work_search[word_count]': form.wordCount,
    'work_search[language_id]': form.language,
    'work_search[fandom_names]': names(form.fandoms),
    'work_search[rating_ids]': form.rating,
    'work_search[archive_warning_ids][]': form.warnings,
    'work_search[category_ids][]': form.categories,
    'work_search[character_names]': names(form.characters),
    'work_search[relationship_names]': names(form.relationships),
    'work_search[freeform_names]': names(form.additionalTags),
    'work_search[excluded_tag_names]': [
      ...form.excludedFandoms,
      ...form.excludedCharacters,
      ...form.excludedRelationships,
      ...form.excludedAdditionalTags,
      ...form.excludedRatings,
      ...form.excludedWarnings,
    ].map(item => ownName(item.name ?? item)).join(','),
    'work_search[hits]': form.hits,
    'work_search[kudos_count]': form.kudos,
    'work_search[comments_count]': form.comments,
    'work_search[bookmarks_count]': form.bookmarks,
    'work_search[sort_column]': form.sortBy,
    'work_search[sort_direction]': form.sortDirection,
  };
  return {
    tagName: form.canonicalTagName,
    filters: searchesFor(form) || page > 1
      ? Object.fromEntries(Object.entries(conditions).filter(([, value]) => filled(value)))
      : {},
  };
}
