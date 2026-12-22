import { isWorkComplete } from './workStatus';

// AO3's four-square: which of its symbols stands for a work's rating, category,
// warnings and completion. A null symbol is an empty square, AO3's way of saying
// "no category" and "no archive warnings apply"; 'unknown' is the grey question mark.

const RATINGS = {
  'General Audiences': 'general',
  'Teen And Up Audiences': 'teen',
  Mature: 'mature',
  Explicit: 'explicit',
};

const CATEGORIES = {
  'F/F': 'ff',
  'F/M': 'fm',
  'M/M': 'mm',
  Multi: 'multi',
  Gen: 'gen',
  Other: 'other',
  None: null,
  'No category': null,
};

function categorySymbol(category) {
  if (!category) return 'unknown';
  if (category in CATEGORIES) return CATEGORIES[category];
  // Several at once are listed as "F/F, M/M".
  return category.includes(',') ? 'multi' : 'unknown';
}

// As AO3 does it: a real warning wins over the author's choice not to warn, which wins
// over "No Archive Warnings Apply". Listings say only yes or no for the first, so the
// other two come from the warning tags. Without any, the square does not promise that
// nothing applies.
function warningSymbol({ warningStatus, warnings }) {
  const said = [].concat(warningStatus ?? [], warnings ?? []);
  if (said.includes('ExternalWork')) return 'external';
  if (warningStatus === 'Yes') return 'yes';
  // Written "Choose" or "Chose", by the page a work was read from.
  if (said.some(text => /Not To Use Archive Warnings/i.test(text))) return 'unspecified';
  return said.includes('No Archive Warnings Apply') ? null : 'unknown';
}

function statusSymbol(work) {
  if (isWorkComplete(work)) return 'complete';
  // A listed external work has "?"; a bookmark not fetched yet has 0.
  const posted = /^\d+$/.test(String(work.currentChapter));
  return posted || work.isCompleted === false ? 'inProgress' : 'unknown';
}

export function fourSquareSymbols(work) {
  return {
    rating: RATINGS[work.rating] ?? 'unknown',
    category: categorySymbol(work.category),
    warnings: warningSymbol(work),
    status: statusSymbol(work),
  };
}
