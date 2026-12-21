// Reader preferences for translation (translation design 8.1): whether translation is
// on for a work, the display mode and the style. Kept in AsyncStorage; no text.

import AsyncStorage from '@react-native-async-storage/async-storage';

export type ReaderMode = 'bilingual' | 'translation' | 'original';
export type ReaderStyle = 'plain' | 'muted' | 'bar';

export interface ReaderPrefs {
  version: 1;
  mode: ReaderMode;
  style: ReaderStyle;
  works: Record<string, true>; // works with translation turned on
}

export const READER_PREFS_KEY = 'TranslationReaderPrefs';
const MAX_WORKS = 5000;

export function parseReaderPrefs(text: string | null): ReaderPrefs {
  const prefs: ReaderPrefs = { version: 1, mode: 'bilingual', style: 'plain', works: {} };
  let raw: any = null;
  try {
    raw = text ? JSON.parse(text) : null;
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object') return prefs;
  if (raw.mode === 'translation' || raw.mode === 'original' || raw.mode === 'bilingual') prefs.mode = raw.mode;
  if (raw.style === 'muted' || raw.style === 'bar' || raw.style === 'plain') prefs.style = raw.style;
  if (raw.works && typeof raw.works === 'object') {
    for (const id of Object.keys(raw.works).slice(0, MAX_WORKS)) {
      if (/^-?\d{1,15}$/.test(id) && raw.works[id] === true) prefs.works[id] = true;
    }
  }
  return prefs;
}

let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

export function loadReaderPrefs(): Promise<ReaderPrefs> {
  return serial(async () => parseReaderPrefs(await AsyncStorage.getItem(READER_PREFS_KEY)));
}

export function updateReaderPrefs(change: (prefs: ReaderPrefs) => void): Promise<ReaderPrefs> {
  return serial(async () => {
    const prefs = parseReaderPrefs(await AsyncStorage.getItem(READER_PREFS_KEY));
    change(prefs);
    await AsyncStorage.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
    return prefs;
  });
}
