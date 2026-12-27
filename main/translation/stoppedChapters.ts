// The chapters whose translation the reader has stopped, or said "Not now" to. They stay stopped when the
// chapter is left and when the app is started again, until the reader goes on: that can cost them money.
// A chapter is named by its work, its id and the language it is translated into.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { idNow } from '../storage/chapterIds';
import { STOPPED_CHAPTERS_KEY } from './deviceOnlyKeys';
import type { TargetLang } from './providers/types';

const MAX_CHAPTERS = 500;
const NAME = /^\d{1,15}:-?\d{1,15}:[\w-]{1,20}$/;

// What was said since the app was started. It counts more than the list: in incognito mode nothing is
// stored, and storing can fail.
const said = new Map<string, boolean>();

export const stopName = (workId: number | string, chapterId: number | string, target: TargetLang) =>
  `${Number(workId)}:${Number(chapterId)}:${target}`;

// The only chapter of a work gets another id when the second one comes.
function nameNow(name: string): string {
  const [workId, chapterId, target] = name.split(':');
  return stopName(workId, idNow(chapterId), target as TargetLang);
}

// Throws when the storage cannot be read.
async function stored(): Promise<string[]> {
  const text = await AsyncStorage.getItem(STOPPED_CHAPTERS_KEY);
  try {
    const list = JSON.parse(text ?? '[]');
    return Array.isArray(list) ? list.filter(name => typeof name === 'string' && NAME.test(name)) : [];
  } catch {
    return [];
  }
}

// One change at a time. One that fails is lost for the next start; it holds no reader up.
let chain: Promise<void> = Promise.resolve();
function change(edit: (list: string[]) => string[]): Promise<void> {
  chain = chain
    .then(async () => {
      const list = await stored();
      const next = edit(list).slice(-MAX_CHAPTERS);
      if (next.join() !== list.join()) await AsyncStorage.setItem(STOPPED_CHAPTERS_KEY, JSON.stringify(next));
    })
    .catch(() => undefined);
  return chain;
}

/** The list for isStopped. Empty when it cannot be read: the reader can still translate. */
export const loadStopped = (): Promise<string[]> => stored().catch(() => []);

export function isStopped(list: string[], name: string): boolean {
  const wanted = nameNow(name);
  for (const [one, stopped] of said) if (nameNow(one) === wanted) return stopped;
  return list.some(one => nameNow(one) === wanted);
}

/** Counts at once. `keep`: also after the next start of the app. */
export function setStopped(name: string, stopped: boolean, keep: boolean): Promise<void> {
  for (const one of [...said.keys()]) if (nameNow(one) === nameNow(name)) said.delete(one);
  said.set(name, stopped);
  if (!keep) return Promise.resolve();
  return change(list => [
    ...list.filter(one => nameNow(one) !== nameNow(name)),
    ...(stopped ? [nameNow(name)] : []),
  ]);
}

/** For the only chapter of a work, whose old id nobody knows after the next start (onlyChapter.js). */
export function renameStopped(workId: number | string, from: number, to: number): Promise<void> {
  const old = `${Number(workId)}:${from}:`;
  return change(list => [
    ...new Set(list.map(name => (name.startsWith(old) ? name.replace(old, `${Number(workId)}:${to}:`) : name))),
  ]);
}
