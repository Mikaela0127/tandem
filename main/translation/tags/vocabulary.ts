// AO3's fixed vocabulary (translation design 11.1). Ratings, archive warnings and
// categories are the same few tags on every work, so they are UI strings in the
// language files and never reach a provider. AO3 tag names are unique across tag
// types, so a fandom or additional tag can never be one of these.

import { normalizeTag } from './resolve';

// AO3's English tag -> language-file key.
export const FIXED_TAG_KEYS: Readonly<Record<string, string>> = {
  'Not Rated': 'ao3_rating_not_rated',
  'General Audiences': 'ao3_rating_general',
  'Teen And Up Audiences': 'ao3_rating_teen',
  Mature: 'ao3_rating_mature',
  Explicit: 'ao3_rating_explicit',
  'Creator Chose Not To Use Archive Warnings': 'ao3_warning_chose_not_to_use',
  'Graphic Depictions Of Violence': 'ao3_warning_violence',
  'Major Character Death': 'ao3_warning_character_death',
  'No Archive Warnings Apply': 'ao3_warning_none_apply',
  'Rape/Non-Con': 'ao3_warning_noncon',
  'Underage Sex': 'ao3_warning_underage',
  // The warning's earlier name, still stored with works saved before AO3 renamed it.
  Underage: 'ao3_warning_underage',
  'F/F': 'ao3_category_ff',
  'F/M': 'ao3_category_fm',
  Gen: 'ao3_category_gen',
  'M/M': 'ao3_category_mm',
  Multi: 'ao3_category_multi',
  Other: 'ao3_category_other',
};

// The language-file key of a rating, warning or category, or null for any other tag.
export function fixedTagKey(tag: string): string | null {
  const norm = normalizeTag(tag);
  return Object.prototype.hasOwnProperty.call(FIXED_TAG_KEYS, norm) ? FIXED_TAG_KEYS[norm] : null;
}
