import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native'; // Import this

const QUEUE_KEY = 'downloadQueue';

export async function getDownloadQueue() {
  try {
    const queueData = await AsyncStorage.getItem(QUEUE_KEY);
    return queueData ? JSON.parse(queueData) : [];
  } catch (error) {
    console.error('Error getting downloadQueue:', error);
    return [];
  }
}

export async function addToDownloadQueue(items) {
  try {
    const currentQueue = await getDownloadQueue();
    const itemsToAdd = Array.isArray(items) ? items : [items];

    const newQueue = [...currentQueue];
    itemsToAdd.forEach(newItem => {
      const exists = newQueue.find(q =>
        q.workId === newItem.workId && q.chapterId === newItem.chapterId
      );
      if (!exists) newQueue.push(newItem);
    });

    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(newQueue));

    DeviceEventEmitter.emit('queue_updated', newQueue);

    return newQueue;
  } catch (error) {
    console.error('Error adding to downloadQueue:', error);
  }
}

const indexIn = (queue, item) =>
  queue.findIndex(q => q.workId === item.workId && q.chapterId === item.chapterId);

export async function isQueued(item) {
  return indexIn(await getDownloadQueue(), item) >= 0;
}

// Takes `item` off the queue. By name: a restored backup can bring another queue meanwhile.
export async function removeDownload(item) {
  try {
    const queue = await getDownloadQueue();
    const at = indexIn(queue, item);
    if (at < 0) return;

    queue.splice(at, 1);
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));

    DeviceEventEmitter.emit('queue_updated', queue);
  } catch (error) {
    console.error('Error popping from queue:', error);
  }
}

export async function peekNextDownload() {
  const queue = await getDownloadQueue();
  return queue.length > 0 ? queue[0] : null;
}