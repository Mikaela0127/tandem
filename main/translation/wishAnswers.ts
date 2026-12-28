// The wishes of authors (authorWishes.ts) that the app knows of, and what the reader has said to them. The tags
// and the summary of a work are always at hand, its notes only on the page that has them: so what a page has
// shown is remembered for the work, and so is "Translate anyway". Stored beside the switch for the translation
// of a work (readerPrefs.ts). "Do not translate" is that switch: once it is on again, the question comes again.

import { updateReaderPrefs, type ReaderPrefs } from './readerPrefs';

// Since the app was started. It counts more than what is stored: in incognito mode nothing is stored, and
// storing can fail.
const shown = new Map<number, string>();
const agreed = new Set<number>();
// The switch as a reader turned it last.
const switched = new Map<number, boolean>();
// What this run has stored: a page that is opened again writes nothing.
const written = new Map<number, string>();

// A failure is lost for the next start; it holds no reader up.
const store = (change: (prefs: ReaderPrefs) => void): Promise<void> =>
  updateReaderPrefs(change).then(
    () => undefined,
    () => undefined,
  );

const without = (prefs: ReaderPrefs, id: number) => prefs.authorWishes.filter(([one]) => one !== id);

/** Whether the reader has said yes since the app was started. */
export const saidYes = (workId: number | string): boolean => agreed.has(Number(workId));

// The open readers. A link can open the work again over the reader, as in stoppedChapters.ts.
const readers = new Set<(workId: number) => void>();

/** `tell` is called with the work whose switch is turned off, in whichever reader. */
export function onSwitchedOff(tell: (workId: number) => void): () => void {
  readers.add(tell);
  return () => {
    readers.delete(tell);
  };
}

/** A reader turns the switch of the work. It stores that itself, but not in incognito mode. */
export function noteSwitch(workId: number | string, on: boolean): void {
  switched.set(Number(workId), on);
  if (!on) readers.forEach(tell => tell(Number(workId)));
}

/** How it was turned last since the app was started; undefined when it was not. */
export const switchedTo = (workId: number | string): boolean | undefined => switched.get(Number(workId));

/** Whether it was turned off, and not on again since, in any reader of the work since the app was started. */
export const switchedOff = (workId: number | string): boolean => switched.get(Number(workId)) === false;

/**
 * The words to ask the reader about before anything of the work is sent; null when there is nothing to ask.
 * `found` is what the caller sees itself, and comes before what another page has shown.
 */
export function wishToAsk(
  workId: number | string,
  prefs: Partial<ReaderPrefs> | null | undefined,
  found: string | null,
): string | null {
  const id = Number(workId);
  if (agreed.has(id) || prefs?.translateAnyway?.[id]) return null;
  return found ?? shown.get(id) ?? prefs?.authorWishes?.find(([one]) => one === id)?.[1] ?? null;
}

/** A page of the work shows these words. `keep`: also after the next start of the app. */
export async function noteWish(workId: number | string, words: string, keep: boolean): Promise<void> {
  const id = Number(workId);
  shown.set(id, words);
  if (!keep || agreed.has(id) || written.get(id) === words) return;
  written.set(id, words);
  await store(prefs => {
    if (!prefs.translateAnyway[id]) prefs.authorWishes = [...without(prefs, id), [id, words]];
  });
}

/** "Translate anyway": counts at once. `keep`: also after the next start of the app. */
export async function sayYes(workId: number | string, keep: boolean): Promise<void> {
  const id = Number(workId);
  agreed.add(id);
  if (!keep) return;
  await store(prefs => {
    prefs.translateAnyway[id] = true;
    prefs.authorWishes = without(prefs, id);
  });
}

/** A backup has replaced the settings: what the reader said before no longer counts. What authors wrote stays known. */
export function settingsReplaced(): void {
  agreed.clear();
  switched.clear();
  written.clear();
}
