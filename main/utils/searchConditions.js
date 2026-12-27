// What a search form asks for, in the reader's words: one entry for each condition. Browse
// shows them under the search box, and the filter form beside the titles of its sections.
import { EMPTY_FORM, normalizeForm } from './searchForm';
import { searchOptions } from './searchOptions';

const SECTIONS = {
  tag: ['canonicalTagName'],
  info: [
    'anyField', 'title', 'creator', 'date', 'completionStatus', 'crossoverStatus', 'singleChapter',
    'wordCount', 'language',
  ],
  tags: [
    'fandoms', 'rating', 'warnings', 'categories', 'characters', 'relationships', 'additionalTags',
  ],
  exclude: [
    'excludedFandoms', 'excludedCharacters', 'excludedRelationships', 'excludedAdditionalTags',
    'excludedRatings', 'excludedWarnings',
  ],
  stats: ['hits', 'kudos', 'comments', 'bookmarks'],
};

// The categories Other and Multi, whose names say nothing alone.
const UNCLEAR = ['24', '2246'];

const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

const nameOf = (options, value) => options.find(option => option.value === value)?.label ?? value;

/** The order of the works, in words: "Hits, Descending". */
export const orderText = (form, t) => {
  const { sortBy, sortDirection } = searchOptions(t);
  return t('screen_browse_condition_order', {
    by: nameOf(sortBy, form.sortBy),
    direction: nameOf(sortDirection, form.sortDirection),
  });
};

/**
 * The conditions of a form, in the order of the filter form: `{ key, section, field, text,
 * excluded, remove }`. The order of the works is one only where it is not the usual one.
 * `remove(form)` gives a form without the condition. It leaves alone what was changed since.
 */
export function conditionsOf(stored, t) {
  const form = normalizeForm(stored);
  const options = searchOptions(t);
  const LABELS = {
    anyField: t('screen_advancedSearch_label_any_field'),
    title: t('screen_advancedSearch_label_title'),
    creator: t('screen_advancedSearch_label_creator'),
    date: t('screen_advancedSearch_label_date'),
    wordCount: t('screen_advancedSearch_label_word_count'),
    language: t('screen_advancedSearch_label_language'),
    rating: t('screen_advancedSearch_label_rating'),
    hits: t('screen_advancedSearch_label_hits'),
    kudos: t('screen_advancedSearch_label_kudos'),
    comments: t('screen_advancedSearch_label_comments'),
    bookmarks: t('screen_advancedSearch_label_bookmarks'),
  };
  // A name says itself what it is; a number or a word does not.
  const inWords = (field, value) => {
    if (field === 'singleChapter') return t('screen_advancedSearch_label_single_chapter');
    const name = options[field] ? nameOf(options[field], value) : value;
    const label =
      field === 'categories' && UNCLEAR.includes(value) ? t('screen_advancedSearch_label_categories') : LABELS[field];
    return label ? t('screen_browse_condition', { label, value: name }) : name;
  };

  const conditions = [];
  for (const [section, fields] of Object.entries(SECTIONS)) {
    for (const field of fields) {
      const add = (value, remove) =>
        conditions.push({
          key: `${field} ${value}`,
          section,
          field,
          text: inWords(field, value),
          excluded: section === 'exclude',
          remove,
        });
      if (Array.isArray(form[field])) {
        for (const item of form[field]) {
          const value = item.name ?? item;
          add(value, from => ({ ...from, [field]: from[field].filter(other => !same(other.name ?? other, value)) }));
        }
      } else if (form[field]) {
        add(form[field], from => (same(from[field], form[field]) ? { ...from, [field]: EMPTY_FORM[field] } : from));
      }
    }
  }

  const { sortBy, sortDirection } = form;
  const upwards = sortDirection !== EMPTY_FORM.sortDirection;
  if (sortBy !== EMPTY_FORM.sortBy || upwards) {
    conditions.push({
      key: `sortBy ${sortBy} ${sortDirection}`,
      section: 'options',
      field: 'sortBy',
      text: t('screen_browse_condition_sort', {
        value: upwards ? orderText(form, t) : nameOf(options.sortBy, sortBy),
      }),
      excluded: false,
      remove: from =>
        from.sortBy === sortBy && from.sortDirection === sortDirection
          ? { ...from, sortBy: EMPTY_FORM.sortBy, sortDirection: EMPTY_FORM.sortDirection }
          : from,
    });
  }
  return conditions;
}

/** What a closed section of the filter form says beside its title; the last one always the order. */
export const summaryOf = (section, conditions, form, t) =>
  section === 'options'
    ? orderText(form, t)
    : conditions.filter(condition => condition.section === section).map(condition => condition.text).join(' · ');
