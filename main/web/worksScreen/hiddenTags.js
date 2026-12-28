import AsyncStorage from '@react-native-async-storage/async-storage';
import { warningStatusOf } from '../../utils/warningStatus';

// An account on AO3 can hide the warnings and the additional tags of all works but its own. AO3 then has a link in
// their place that shows them. It is no tag, but up to 0.1.8 its words were stored as one.
const LINK = /^(?:https?:\/\/[^/]+)?\/tags\/show_hidden(?:\?|$)/;
const WORDS = { warnings: 'Show warnings', freeforms: 'Show additional tags' };

export const showsHiddenTags = link => LINK.test(link?.getAttribute('href') ?? '');

/**
 * What a work has where the reader's own page of it hides tags: those that were stored before. `hides`: { warnings,
 * freeforms }, of each whether it is hidden. `work`: as stored, or null.
 */
export function withStoredTags(metadata, hides, work) {
  const { warnings = [], tags = [] } = work ?? {};
  const kept = {};
  if (hides.warnings) kept.warnings = warnings.filter(name => name !== WORDS.warnings);
  if (hides.freeforms) {
    // AO3 has the additional tags after all others. One of the others that is gone by now can stay among them until a check
    // gets the page for a guest.
    const last = Math.max(-1, ...metadata.tags.map(name => tags.lastIndexOf(name)));
    kept.freeforms = tags.includes(WORDS.freeforms) ? [] : tags.slice(last + 1);
  }
  return withStatus({ ...metadata, ...kept }, hides, work);
}

/** The same for a guest's page, which shows them all: of those that were stored, the ones that the work still has. */
export function withoutHiddenTags(metadata, hides, work) {
  const kept = {};
  if (hides.warnings) kept.warnings = metadata.warnings.filter(name => work?.warnings?.includes(name));
  if (hides.freeforms) kept.freeforms = metadata.freeforms.filter(name => work?.tags?.includes(name));
  return withStatus({ ...metadata, ...kept }, hides, work);
}

// In its lists AO3 shows such an account all the same whether there are warnings: that stays. A status that was stored
// beside the words was made of them.
function withStatus(metadata, hides, work) {
  const isFromList = hides.warnings && !metadata.warnings.length && work && !work.warnings?.length;
  return { ...metadata, warningStatus: isFromList ? work.warningStatus : warningStatusOf(metadata.warnings) };
}

// What the account hides, as far as the pages that the reader was given said so: a guest's page cannot tell. It is no
// more than a note, so a storage that fails only costs that.
const STORAGE_KEY = 'HidesTags';

async function noted() {
  try {
    return JSON.parse(await AsyncStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

/** `hides`: as above, without what the page does not tell. */
export async function noteHiddenTags(hides) {
  const before = await noted();
  if (Object.keys(hides).every(kind => hides[kind] === before[kind])) return;
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...before, ...hides })).catch(() => {});
}

/** What the account hides. `work`: as stored. The words in it tell, too, before the first note, and go with the next save. */
export async function hiddenTags(work) {
  const told = {};
  if (work?.warnings?.includes(WORDS.warnings)) told.warnings = true;
  if (work?.tags?.includes(WORDS.freeforms)) told.freeforms = true;
  const hides = { ...told, ...(await noted()) };
  await noteHiddenTags(hides);
  return hides;
}
