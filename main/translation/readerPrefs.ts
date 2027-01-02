// Reader preferences for translation (translation design 8.1): whether translation is
// on for a work, the display mode and the style, and whether AO3 tags are translated
// (11.1). Kept in AsyncStorage; no text but the authors' own words about translation.

import AsyncStorage from '@react-native-async-storage/async-storage';

export type ReaderMode = 'bilingual' | 'translation' | 'original';
export type ReaderStyle = 'plain' | 'muted' | 'bar';

export type Currency = 'USD' | 'CNY';

export interface ReaderPrefs {
  version: 1;
  mode: ReaderMode;
  style: ReaderStyle;
  works: Record<string, true>; // works with translation turned on
  // Works that are translated although their author asks for no translation, and the sentence that a page of
  // a work has shown, the newest last (wishAnswers.ts).
  translateAnyway: Record<string, true>;
  authorWishes: [workId: number, words: string][];
  // A chapter whose estimate is above this, in the provider's currency, asks first
  // (translation design 10).
  costThreshold: Record<Currency, number>;
  // A soft monthly budget per currency; 0 means none. Whole-work translation warns
  // before a job would cross it (translation design 10).
  monthlyBudget: Record<Currency, number>;
  // "Translate tags" in translation settings: off until the reader turns it on
  // (decision D4).
  translateTags: boolean;
  // "Translate search results": titles, and summaries when `resultsScope` says so, of
  // works in AO3 lists, by the provider `resultsConfigId` (a saved configuration's id;
  // null for the one used for reading). Off until the reader turns it on.
  translateResults: boolean;
  resultsScope: ResultsScope;
  resultsConfigId: string | null;
}

export type ResultsScope = 'titles' | 'titles_summaries';

export const DEFAULT_COST_THRESHOLD: Readonly<Record<Currency, number>> = { USD: 0.1, CNY: 0.7 };
export const MAX_COST_THRESHOLD = 1000;
export const MAX_MONTHLY_BUDGET = 1_000_000;

export const READER_PREFS_KEY = 'TranslationReaderPrefs';
const MAX_WORKS = 5000;
const MAX_WISHES = 300;
const MAX_WISH_LENGTH = 300;

function worksIn(raw: any): Record<string, true> {
  const works: Record<string, true> = {};
  if (!raw || typeof raw !== 'object') return works;
  const ids = Object.keys(raw).filter(id => /^-?\d{1,15}$/.test(id) && raw[id] === true);
  for (const id of ids.slice(-MAX_WORKS)) works[id] = true;
  return works;
}

// Beyond the limit the oldest works go, but not the one that comes now, however old. An object lists its
// numbers from the lowest up, and AO3 counts its works up: when each was added is not known.
function dropOldest(works: Record<string, true>, before: Record<string, true>): void {
  const over = Object.keys(works).length - MAX_WORKS;
  if (over <= 0) return;
  for (const id of Object.keys(works).filter(one => before[one]).slice(0, over)) delete works[id];
}

const isWish = (one: any): one is [number, string] =>
  Array.isArray(one) && Number.isInteger(one[0]) && typeof one[1] === 'string' && !!one[1] && one[1].length <= MAX_WISH_LENGTH;

export function parseReaderPrefs(text: string | null): ReaderPrefs {
  const prefs: ReaderPrefs = {
    version: 1,
    mode: 'bilingual',
    style: 'plain',
    works: {},
    translateAnyway: {},
    authorWishes: [],
    costThreshold: { ...DEFAULT_COST_THRESHOLD },
    monthlyBudget: { USD: 0, CNY: 0 },
    translateTags: false,
    translateResults: false,
    resultsScope: 'titles_summaries',
    resultsConfigId: null,
  };
  let raw: any = null;
  try {
    raw = text ? JSON.parse(text) : null;
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object') return prefs;
  if (raw.mode === 'translation' || raw.mode === 'original' || raw.mode === 'bilingual') prefs.mode = raw.mode;
  if (raw.style === 'muted' || raw.style === 'bar' || raw.style === 'plain') prefs.style = raw.style;
  prefs.translateTags = raw.translateTags === true;
  prefs.translateResults = raw.translateResults === true;
  if (raw.resultsScope === 'titles' || raw.resultsScope === 'titles_summaries') prefs.resultsScope = raw.resultsScope;
  if (typeof raw.resultsConfigId === 'string' && /^[\w-]{1,100}$/.test(raw.resultsConfigId)) {
    prefs.resultsConfigId = raw.resultsConfigId;
  }
  if (raw.costThreshold && typeof raw.costThreshold === 'object') {
    for (const c of ['USD', 'CNY'] as const) {
      const v = raw.costThreshold[c];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_COST_THRESHOLD) {
        prefs.costThreshold[c] = v;
      }
    }
  }
  if (raw.monthlyBudget && typeof raw.monthlyBudget === 'object') {
    for (const c of ['USD', 'CNY'] as const) {
      const v = raw.monthlyBudget[c];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_MONTHLY_BUDGET) {
        prefs.monthlyBudget[c] = v;
      }
    }
  }
  prefs.works = worksIn(raw.works);
  prefs.translateAnyway = worksIn(raw.translateAnyway);
  if (Array.isArray(raw.authorWishes)) prefs.authorWishes = raw.authorWishes.filter(isWish).slice(-MAX_WISHES);
  return prefs;
}

let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

/** For a restore, which brings settings of its own: a change under way would put the old ones back. */
export const betweenPrefsChanges = <T>(run: () => Promise<T>): Promise<T> => serial(run);

export function loadReaderPrefs(): Promise<ReaderPrefs> {
  return serial(async () => parseReaderPrefs(await AsyncStorage.getItem(READER_PREFS_KEY)));
}

export function updateReaderPrefs(change: (prefs: ReaderPrefs) => void): Promise<ReaderPrefs> {
  return serial(async () => {
    const prefs = parseReaderPrefs(await AsyncStorage.getItem(READER_PREFS_KEY));
    const before = { works: { ...prefs.works }, translateAnyway: { ...prefs.translateAnyway } };
    change(prefs);
    dropOldest(prefs.works, before.works);
    dropOldest(prefs.translateAnyway, before.translateAnyway);
    await AsyncStorage.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
    return prefs;
  });
}
