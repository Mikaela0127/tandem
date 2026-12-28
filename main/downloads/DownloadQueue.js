import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native'; // Import this
import { forLog } from '../web/hideFromLog';

const QUEUE_KEY = 'downloadQueue';
const FAILED_LIST_KEY = 'failedDownloads';

// Up to 0.1.7 a link stored its work under an id like "7?view_adult=true" (mergeLinkedWorks.js). Its
// chapters can still wait under that one, also in a backup.
const ofWork = item => ({ ...item, workId: String(item.workId).replace(/^(\d+).*/, '$1') });

/** Anybody can have made a backup, and these two become a folder and a file. */
export const isChapter = ({ workId, chapterId }) => /^\d+$/.test(workId) && /^-?\d+$/.test(chapterId);

// Rejects when the phone cannot read the list: taken for an empty one it would be written back like that.
async function read(key) {
  const list = await AsyncStorage.getItem(key);
  try {
    return list ? JSON.parse(list).map(ofWork).filter(isChapter) : [];
  } catch (error) {
    console.error(`Error getting ${key}:`, forLog(error));
    return [];
  }
}

export const getDownloadQueue = () =>
  read(QUEUE_KEY).catch(error => {
    console.error('Error getting downloadQueue:', forLog(error));
    return [];
  });

// A change reads a whole list and writes it back, so each waits for the one before: of two at the same
// time the first would be lost.
let lastChange = Promise.resolve();

/** For a restore, which brings lists of its own: a change under way would put the old ones back. */
export function betweenChanges(run) {
  const done = lastChange.then(run);
  lastChange = done.catch(() => {});
  return done;
}

// `change` gets the list and gives the new one, or nothing if it stays as it is.
const changeList = (key, event, change) =>
  betweenChanges(async () => {
    const list = change(await read(key));
    if (!list) return undefined;
    await AsyncStorage.setItem(key, JSON.stringify(list));
    DeviceEventEmitter.emit(event, list);
    return list;
  });

const changeQueue = change => changeList(QUEUE_KEY, 'queue_updated', change);
const changeFailures = change => changeList(FAILED_LIST_KEY, 'failures_updated', change);

const nameOf = ({ workId, chapterId }) => `${workId}/${chapterId}`;
const indexIn = (queue, item) => queue.findIndex(q => nameOf(q) === nameOf(item));

export async function addToDownloadQueue(items) {
  try {
    const itemsToAdd = [items].flat().filter(isChapter);
    return await changeQueue(queue => {
      const newQueue = [...queue];
      itemsToAdd.forEach(newItem => {
        if (indexIn(newQueue, newItem) < 0) newQueue.push(newItem);
      });
      return newQueue;
    });
  } catch (error) {
    console.error('Error adding to downloadQueue:', forLog(error));
  }
}

export async function isQueued(item) {
  return indexIn(await read(QUEUE_KEY), item) >= 0;
}

// Takes these off the queue, and tells whether they are off it. By name: a restored backup can bring
// another queue meanwhile.
export async function removeDownloads(items) {
  try {
    await changeQueue(queue => {
      const left = queue.filter(q => indexIn(items, q) < 0);
      return left.length < queue.length ? left : undefined;
    });
    return true;
  } catch (error) {
    console.error('Error popping from queue:', forLog(error));
  }
}

// `waits`: AO3, the network or the phone failed, not the chapters. They are tried again with the next downloads.
export async function addFailedDownloads(items, reason, waits) {
  const failures = items.map(item => ({ ...item, failedAt: Date.now(), reason, waits }));
  try {
    // Before the earlier ones: else those that fail each time would always have the first tries.
    return await changeFailures(list => [...failures, ...list]);
  } catch (error) {
    console.warn('Storage Error', forLog(error));
  }
}

// Puts the failed ones that wait back on the queue. If that fails, the others are downloaded without them.
export async function queueWaiting() {
  try {
    const waiting = (await read(FAILED_LIST_KEY)).filter(({ waits }) => waits);
    if (!waiting.length) return;
    const queued = await addToDownloadQueue(
      waiting.map(({ workId, chapterId, waits }) => ({ workId, chapterId, waits })),
    );
    if (queued) await changeFailures(list => list.filter(item => !item.waits || indexIn(waiting, item) < 0));
  } catch (error) {
    console.error('Error queueing failed downloads:', forLog(error));
  }
}

// For the only chapter of a work when it gets another id. It can wait under that one already.
export async function renameDownload(workId, from, to) {
  const old = { workId, chapterId: from };
  const rename = list => {
    if (indexIn(list, old) < 0) return undefined;
    const renamed = list.map(item => (indexIn([old], item) < 0 ? item : { ...item, chapterId: to }));
    return renamed.filter((item, i) => indexIn(renamed, item) === i);
  };
  await changeQueue(rename);
  await changeFailures(rename);
}

const without = chapterId => list => {
  const left = list.filter(item => chapterId !== undefined && String(item.chapterId) !== String(chapterId));
  return left.length < list.length ? left : undefined;
};

/** Takes a chapter off the failures: it is tried again. That it stays there is no reason to stop anything. */
export async function forgetFailedDownloads(chapterId) {
  try {
    await changeFailures(without(chapterId));
  } catch (error) {
    console.error('Error forgetting failed downloads:', forLog(error));
  }
}

/**
 * For a chapter that the reader has deleted, or for all: it would come again. The queue comes second,
 * because a failure can just be on its way there (queueWaiting).
 */
export async function forgetDownloads(chapterId) {
  await forgetFailedDownloads(chapterId);
  try {
    await changeQueue(without(chapterId));
  } catch (error) {
    console.error('Error forgetting waiting downloads:', forLog(error));
  }
}

export async function peekNextDownload() {
  const queue = await getDownloadQueue();
  return queue.length > 0 ? queue[0] : null;
}
