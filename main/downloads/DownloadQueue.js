import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native'; // Import this

const QUEUE_KEY = 'downloadQueue';
const FAILED_LIST_KEY = 'failedDownloads';

async function read(key) {
  try {
    const list = await AsyncStorage.getItem(key);
    return list ? JSON.parse(list) : [];
  } catch (error) {
    console.error(`Error getting ${key}:`, error);
    return [];
  }
}

export const getDownloadQueue = () => read(QUEUE_KEY);

// A change reads a whole list and writes it back, so each waits for the one before: of two at the same
// time the first would be lost.
let lastChange = Promise.resolve();

// `change` gets the list and gives the new one, or nothing if it stays as it is.
function changeList(key, event, change) {
  const done = lastChange.then(async () => {
    const list = change(await read(key));
    if (!list) return undefined;
    await AsyncStorage.setItem(key, JSON.stringify(list));
    DeviceEventEmitter.emit(event, list);
    return list;
  });
  lastChange = done.catch(() => {});
  return done;
}

const changeQueue = change => changeList(QUEUE_KEY, 'queue_updated', change);
const changeFailures = change => changeList(FAILED_LIST_KEY, 'failures_updated', change);

const indexIn = (queue, item) =>
  queue.findIndex(q => q.workId === item.workId && q.chapterId === item.chapterId);

export async function addToDownloadQueue(items) {
  try {
    const itemsToAdd = Array.isArray(items) ? items : [items];
    return await changeQueue(queue => {
      const newQueue = [...queue];
      itemsToAdd.forEach(newItem => {
        if (indexIn(newQueue, newItem) < 0) newQueue.push(newItem);
      });
      return newQueue;
    });
  } catch (error) {
    console.error('Error adding to downloadQueue:', error);
  }
}

export async function isQueued(item) {
  return indexIn(await getDownloadQueue(), item) >= 0;
}

// Takes `item` off the queue. By name: a restored backup can bring another queue meanwhile.
export async function removeDownload(item) {
  try {
    await changeQueue(queue => {
      const at = indexIn(queue, item);
      return at < 0 ? undefined : queue.filter((_, i) => i !== at);
    });
  } catch (error) {
    console.error('Error popping from queue:', error);
  }
}

export async function addFailedDownload(item, reason) {
  try {
    await changeFailures(list => [...list, { ...item, failedAt: Date.now(), reason }]);
  } catch (error) {
    console.warn('Storage Error', error);
  }
}

// Before the chapter is tried again.
export const removeFailedDownload = chapterId =>
  changeFailures(list => list.filter(f => String(f.chapterId) !== String(chapterId)));

export async function peekNextDownload() {
  const queue = await getDownloadQueue();
  return queue.length > 0 ? queue[0] : null;
}
