import notifee, { AndroidImportance } from 'react-native-notify-kit';
import { addFailedDownloads, getDownloadQueue, isQueued, queueWaiting, removeDownloads } from './DownloadQueue';
import { DeviceEventEmitter } from 'react-native';
import i18n from 'i18next';
import { downloadChapter, isDownloaded } from './Downloader';
import { idNow } from '../storage/chapterIds';
import { notify } from '../utils/notify';
import { RateLimitedError } from '../web/ao3Pace';
import { failureKind, isAboutWork } from '../web/updateScope';

const CHANNEL_ID = 'download_channel';
const NOTIFICATION_ID = 'download_progress';
// AO3, the network or a phone that fails so many chapters in a row is down or full: the rest would fail too.
const MAX_FAILURES_IN_A_ROW = 5;

let isProcessing = false;

// Helper function for the delay
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `failures`: how often AO3, the network or the phone has just failed. Each time there is twice as long to wait.
async function downloadTask(item, failures) {
  try {
    const minDelay = 1500;
    const maxDelay = 4000;
    const randomDelay = Math.floor(Math.random() * (maxDelay - minDelay + 1) + minDelay) * 2 ** failures;

    if (await isDownloaded(item.workId, item.chapterId)) {
      console.log(`Chapter ${item.chapterId} from work ${item.workId} is already downloaded. Skipping...`);
      return;
    }

    console.log(`Waiting ${randomDelay}ms before downloading: ${item.chapterId}`);

    await sleep(randomDelay);
    // Deleted by the reader meanwhile, or on the queue under another id now: then its turn comes with that.
    if (!(await isQueued(item))) return;

    console.log(`Starting download for: ${item.chapterId}`);

    // No AbortSignal: a queued download is not cancelled once its turn comes.
    await downloadChapter(item.workId, item.chapterId);

    DeviceEventEmitter.emit('download_completed', {
      chapterId: String(idNow(item.chapterId)),
      success: true,
    });
    return true;
  } catch (e) {
    console.error(`Error downloading ${item.chapterId}:`, e);

    DeviceEventEmitter.emit('download_completed', {
      chapterId: String(idNow(item.chapterId)),
      success: false,
    });
    throw e;
  }
}

export async function processQueue() {
  if (isProcessing) return;
  isProcessing = true;

  let failedCount = 0;
  let hasNews = false;
  let successCount = 0;
  let failuresInARow = 0;

  try {
    await queueWaiting();
    let queue = await getDownloadQueue();
    let initialTotal = queue.length;
    let processed = 0;

    if (initialTotal === 0) {
      isProcessing = false;
      return;
    }

    await notifee.createChannel({
      id: CHANNEL_ID,
      name: i18n.t('notification_downloads_channel'),
      importance: AndroidImportance.LOW,
    });

    while (true) {
      queue = await getDownloadQueue();
      if (queue.length === 0) break;

      // Those that failed before come last: they can fail each time, and AO3 is not down for that.
      const item = queue.find(({ waits }) => !waits) ?? queue[0];

      const currentTotal = processed + queue.length;
      if (currentTotal > initialTotal) initialTotal = currentTotal;

      await notify({
        id: NOTIFICATION_ID,
        title: i18n.t('notification_downloading'),
        body: i18n.t('notification_downloading_item', { n: processed + 1, total: initialTotal }),
        android: {
          channelId: CHANNEL_ID,
          ongoing: true,
          onlyAlertOnce: true,
          progress: {
            max: initialTotal,
            current: processed,
            indeterminate: false
          },
        },
      });

      let done = [item];
      try {
        // One that is there already was counted when it came: it can get another id during its download.
        if (await downloadTask(item, failuresInARow)) {
          failuresInARow = 0;
          successCount++;
          hasNews = true;
        }
      } catch (error) {
        console.error(`Download failed:`, error);
        const kind = failureKind(error, e => e instanceof RateLimitedError);
        // Only errors of the phone have a code: the chapter came, and could not be saved.
        const waits = !!error.code || !isAboutWork(error, kind);
        if (kind === 'pause') failuresInARow = MAX_FAILURES_IN_A_ROW;
        else failuresInARow = waits ? failuresInARow + 1 : 0;
        // A backup restored meanwhile brought its own queue and failures.
        const queued = await isQueued(item);
        if (queued && failuresInARow >= MAX_FAILURES_IN_A_ROW) {
          done = await getDownloadQueue();
          if (item.waits && kind !== 'pause') {
            // What was added during this last try has not been asked for yet.
            done = done.filter(download => download.waits);
            failuresInARow = 0;
          }
        }
        // With the rest of the queue, which has not been tried: all of them are on the failed list now.
        if (queued) failedCount += done.length;
        // Those that were told as failed before, and wait still, are no news.
        hasNews = hasNews || (queued && done.some(download => !(waits && download.waits)));
        // They stay on the queue if the phone is too full for a longer list.
        if (queued && !(await addFailedDownloads(done, error.message, waits))) break;
      }
      // Else the same one would come again and again. The next run goes on with it.
      if (!(await removeDownloads(done))) break;
      processed += done.length;
    }

  } catch (error) {
    console.error("Manager Critical Error:", error);
  } finally {
    isProcessing = false;

    await notifee.cancelNotification(NOTIFICATION_ID);

    if (hasNews) {
      await notify({
        id: 'download_summary', // Different ID so it doesn't get cancelled
        title: i18n.t(failedCount > 0 ? 'notification_downloads_done_errors' : 'notification_downloads_done'),
        body: i18n.t('notification_downloads_result', { done: successCount, failed: failedCount }),
        android: { channelId: CHANNEL_ID },
      });
    }
  }
}
