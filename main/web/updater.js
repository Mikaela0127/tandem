import { AppRegistry, NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchWorkFromWorkID } from './worksScreen/fetchWork';
import { database, LibraryReplacedError } from '../storage/DatabaseManager';
import { WorkDAO } from '../storage/dao/WorkDAO';
import { UpdateDAO } from '../storage/dao/UpdateDAO';
import { Update } from '../storage/models/update';
import notifee, {
  AndroidForegroundServiceType,
  AndroidImportance,
  AndroidStyle,
} from 'react-native-notify-kit';
import i18n from 'i18next';
import { getJsonSettings, updateJsonSettings } from '../storage/jsonSettings';
import { ChapterDAO } from '../storage/dao/ChapterDAO';
import { keepOnlyChapters } from '../storage/onlyChapter';
import { processQueue } from '../downloads/DownloadManager';
import { addToDownloadQueue } from '../downloads/DownloadQueue';
import { fetchBookmarks } from './other/bookmarks';
import { LibraryDAO } from '../storage/dao/LibraryDAO';
import { getUsername } from '../storage/Credentials';
import { DEFAULT_CATEGORY, loadCategories } from '../storage/categories';
import { failureKind, isAboutWork, newChapters, noteFillTry, worksToCheck, worksToFill } from './updateScope';
import { RateLimitedError } from './ao3Pace';
import { finishInterruptedLogout } from './account/logout';
import { notify } from '../utils/notify';
import { forLog } from './hideFromLog';

const { LibraryScheduler } = NativeModules;

const MAX_FAILURES_IN_A_ROW = 5;
const isPause = error => error instanceof RateLimitedError;

// The checks of complete works with chapters missing (updateScope.js, noteFillTry).
const FILL_TRIES_KEY = 'ChapterFillTries';

async function loadFillTries() {
  try {
    return JSON.parse(await AsyncStorage.getItem(FILL_TRIES_KEY)) || {};
  } catch (error) {
    console.error('Error loading the chapter checks:', forLog(error));
    return {};
  }
}

async function saveFillTries(tries) {
  try {
    await AsyncStorage.setItem(FILL_TRIES_KEY, JSON.stringify(tries));
  } catch (error) {
    console.error('Error saving the chapter checks:', forLog(error));
  }
}

if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask('LibraryUpdate', () => async () => {
    // This can be the first start since then, without the app being shown (app.jsx).
    await finishInterruptedLogout();
    await run();
  });
  notifee.registerForegroundService(
    () =>
      new Promise(() => {/*Never actually resolve*/}),
  );
}

export const getMergedIconName = work => {
  let r = 'nr';
  switch (work.rating) {
    case 'General Audiences':
      r = 'gen';
      break;
    case 'Teen And Up Audiences':
      r = 'teen';
      break;
    case 'Mature':
      r = 'mat';
      break;
    case 'Explicit':
      r = 'exp';
      break;
    case 'Not Rated':
      r = 'nr';
      break;
  }

  let c = 'gen';
  const cat = work.category || '';
  if (cat.split(' ').length > 1 && cat !== 'No category') c = 'multi';
  else if (cat === 'F/F') c = 'ff';
  else if (cat === 'F/M') c = 'fm';
  else if (cat === 'M/M') c = 'mm';
  else if (cat === 'Multi') c = 'multi';
  else if (cat === 'Other') c = 'other';
  else if (cat === 'Gen') c = 'gen';

  // Also where the warnings are not known, as for an account that hides them. AO3 does so for a work without any.
  let w = 'cntua';
  const warn = [work.warningStatus, ...(work.warnings || [])].join(', ');
  if (work.warningStatus === 'Yes' || warn.includes('WarningGiven')) w = 'warn';
  else if (warn.includes('Not To Use Archive Warnings')) w = 'cntua';
  else if (warn.includes('No Archive')) w = 'none';
  else if (warn.includes('External')) w = 'ext';

  const isComplete =
    work.isCompleted ||
    (work.chapterCount > 0 && work.chapterCount === work.currentChapter);
  const s = isComplete ? 'comp' : 'wip';

  return `ic_${r}_${c}_${w}_${s}`.toLowerCase();
};

const getEmojiStatus = work => {
  let text = '';
  if (work.rating === 'Explicit') text += '🔞 ';
  else if (work.rating === 'Mature') text += '🛑 ';
  if (work.warningStatus === 'Yes') text += '⚠️ ';
  if (work.category && work.category !== 'No category') {
    text += `[${work.category}] `;
  }
  return text;
};

export const setup = async intervalMinutes => {
  if (!LibraryScheduler) {
    console.warn(
      '[LibraryScheduler] Native module not found — background updates disabled.',
    );
    return;
  }

  if (intervalMinutes === -1) {
    cancel();
    return;
  }

  const settings = await getJsonSettings();
  const restrictionArray = settings.updateRestriction;
  let networkType = 'NONE';

  if (restrictionArray && restrictionArray.length > 0) {
    const first = restrictionArray[0];
    switch (first) {
      case 0:
        networkType = 'NONE';
        break;
      case 1:
        networkType = 'UNMETERED';
        break;
      // case 2:
      //   networkType = 'UNMETERED';
      //   break;
      case 3:
        networkType = 'NOT_ROAMING';
        break;
    }
  }

  LibraryScheduler.schedule(intervalMinutes, networkType);
  console.log(
    `[LibraryScheduler] Scheduled every ${intervalMinutes} min, network: ${networkType}`,
  );
};

export const cancel = () => {
  if (!LibraryScheduler) return;
  LibraryScheduler.cancel();
  console.log('[LibraryScheduler] Cancelled.');
};

// One update at a time: a manual refresh while the scheduled one runs (or the other
// way round) joins the run already going instead of checking every work again.
let running = null;

export const run = () => {
  if (!running) {
    running = runOnce().finally(() => {
      running = null;
    });
  }
  return running;
};

const runOnce = async () => {
  // Before the settings are read: the first open finishes an interrupted restore. A failure
  // is reported by the open in runUpdate.
  await database.open().catch(() => {});
  const settings = await getJsonSettings();
  const useCompactNotification = settings.compactNotifications;

  try {
    await runUpdate(useCompactNotification, settings);
  } finally {
    try {
      await notifee.stopForegroundService();
    } catch (stopError) {
      console.log('[LibraryScheduler] Failed to stop foreground service:', forLog(stopError));
    }
  }
};

// The works among the newest bookmarks that are not in the library yet.
async function addNewBookmarks(workDAO, libraryDAO) {
  const page = await fetchBookmarks(1, undefined, undefined, true);

  for (const bookmark of page?.works ?? []) {
    // Not a series, which has no id here, nor a work that AO3 does not show yet: that one is added
    // when its chapters can be counted.
    if (!bookmark.id || typeof bookmark.currentChapter !== 'number') continue;
    if (await libraryDAO.isInLibrary(bookmark.id)) continue;

    // A work already cached keeps its chapter count: what was posted since then is new. That of
    // the list stands for one that is not: its chapters were there when it was bookmarked.
    if (!(await workDAO.get(bookmark.id))) await workDAO.add(bookmark);
    // Read now: the reader can rename the category while the check runs.
    const { bookmarksCategory } = await getJsonSettings();
    const exists = (await loadCategories()).includes(bookmarksCategory);
    // Again: the reader can have added it meanwhile, to a category of their choice.
    if (await libraryDAO.isInLibrary(bookmark.id)) continue;
    await libraryDAO.add(bookmark.id, exists ? bookmarksCategory : DEFAULT_CATEGORY);
  }
}

const runUpdate = async (useCompactNotification, settings) => {
  try {
    const channelId = await notifee.createChannel({
      id: 'updateWorks',
      name: i18n.t('notification_updates_channel'),
      importance: AndroidImportance.DEFAULT,
    });

    const progressChannelId = await notifee.createChannel({
      id: 'updateProgress',
      name: i18n.t('notification_progress_channel'),
      importance: AndroidImportance.LOW,
    });

    const db = await database.open();
    // This can be the first start with this version, without the app being shown (app.jsx).
    await keepOnlyChapters(database.onlyMoved);
    const workDAO = new WorkDAO(db);
    const updateDAO = new UpdateDAO(db);
    const chapterDAO = new ChapterDAO(db);
    const libraryDAO = new LibraryDAO(db);

    // AO3 failing several times in a row (down, overloaded, or a pause it asked for) ends the run: the
    // rest would fail too, and each try is another request.
    let failuresInARow = 0;
    // The works in the library are checked also when the bookmarks fail.
    let stoppedEarly = false;
    try {
      // getUsername gives null when nobody is logged in.
      if ((await getUsername()) && settings.addBookmarksToCategory) await addNewBookmarks(workDAO, libraryDAO);
    } catch (error) {
      if (error instanceof LibraryReplacedError) throw error;
      console.log('[LibraryScheduler] Bookmarks not added:', forLog(error));
      const kind = failureKind(error, isPause);
      stoppedEarly = kind === 'pause';
      if (!isAboutWork(error, kind)) failuresInARow = 1;
    }

    const works = await workDAO.getAll();
    const libraryIds = await libraryDAO.workIds();
    const storedChapters = await chapterDAO.countByLibraryWork();
    let fillTries = await loadFillTries();
    const toFill = new Set(worksToFill(works, libraryIds, storedChapters, fillTries));
    // Works that may have new chapters first: AO3 failing ends the run early.
    const toUpdate = [...worksToCheck(works, libraryIds), ...toFill];

    const noteTry = async (workId, posted, stored) => {
      // A restored backup brought its own.
      if (!database.isCurrent(db)) throw new LibraryReplacedError();
      fillTries = noteFillTry(fillTries, workId, posted, stored);
      await saveFillTries(fillTries);
    };

    await notify({
      id: 'scanning_progress',
      title: i18n.t('notification_checking'),
      body: i18n.t('notification_checking_count', { n: toUpdate.length }),
      android: {
        channelId: progressChannelId,
        progress: { max: toUpdate.length, current: 0, indeterminate: false },
        onlyAlertOnce: true,
        ongoing: true,
        asForegroundService: true,
        foregroundServiceTypes: [
          AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
        ],
      },
    });

    const randomDelay = (min, max) =>
      new Promise(resolve =>
        setTimeout(resolve, Math.random() * (max - min) + min),
      );

    // Work id -> the ids of its chapters. Read now: during the check the reader's own opening of a work can store more of
    // them.
    const chaptersBefore = new Map();
    for (const { id } of toUpdate) {
      chaptersBefore.set(id, new Set((await chapterDAO.getChaptersForWork(id)).map(ch => ch.id)));
    }

    const updatedWorks = [];
    const errorWork = stoppedEarly ? [...toUpdate] : [];

    // Downloads and announces what is new of a work since it was `uwork`.
    const tellOfNew = async (uwork, updatedWork) => {
      // Counted from the chapters posted when the work was saved, not from those stored:
      // chapters that were already posted then are not announced as new.
      const news = newChapters(updatedWork, uwork.currentChapter, chaptersBefore.get(uwork.id));
      if (!news.length) return;

      if (settings.downloadOnUpdate) {
        // The fetch queues only what it is the first to store: not a chapter that came as the reader opened the work
        // since the check began. The queue takes none twice.
        const posted = news.filter(({ id }) => id);
        if (posted.length > 0) {
          await addToDownloadQueue(posted.map(({ id }) => ({ workId: updatedWork.id, chapterId: id })));
          processQueue();
        }
      }

      for (const { number, id } of news) {
        const update = new Update({
          workId: updatedWork.id,
          chapterNumber: number,
          chapterID: id ? String(id) : `${updatedWork.id}_${number}`,
          date: Date.now(),
        });
        await updateDAO.add(update);
      }

      updatedWorks.push(updatedWork);

      if (!useCompactNotification) {
        const iconName = getMergedIconName(updatedWork);
        const chaptersStr = news.map(({ number }) => number).join(', ');

        await notify({
          id: `work_${updatedWork.id}`,
          title: updatedWork.title,
          body: i18n.t('notification_new_chapters', { chapters: chaptersStr }),
          data: {
            action: 'OPEN_WORK',
            workId: updatedWork.id,
            chapterNumber: news[0].number,
            ...(news[0].id && { chapterID: String(news[0].id) }),
          },
          android: {
            channelId,
            groupId: 'library_updates',
            largeIcon: iconName,
            pressAction: {
              id: 'default',
              launchActivity: 'default',
            },
          },
        });
      }
    };

    for (let i = 0; i < toUpdate.length && !stoppedEarly; i++) {
      const uwork = toUpdate[i];
      const filling = toFill.has(uwork);
      // Added from a list, which has no chapters: those it counted are not new either.
      const onlyLater = filling || !storedChapters.get(String(uwork.id));
      const noteFailedFill = () =>
        noteTry(uwork.id, uwork.currentChapter, storedChapters.get(String(uwork.id)) || 0);
      await notify({
        id: 'scanning_progress',
        title: i18n.t('notification_updating'),
        body: `${Math.floor((i / toUpdate.length) * 100)}% : ${uwork.title}`,
        android: {
          channelId: progressChannelId,
          progress: { max: toUpdate.length, current: i },
          onlyAlertOnce: true,
          ongoing: true,
          asForegroundService: true,
          foregroundServiceTypes: [
            AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
          ],
        },
      });

      try {
        await randomDelay(500, 1500);
        const updatedWork = await updateWork(
          uwork.id,
          workDAO,
          chapterDAO,
          // Old chapters listed at last are not downloaded: that is a request to AO3 for each.
          // Those posted since are queued below.
          onlyLater ? { ...settings, downloadOnUpdate: false } : settings,
        );
        if (!updatedWork) {
          // AO3 answered, but not with this work's page: this work alone.
          errorWork.push(uwork);
          if (filling) await noteFailedFill();
          continue;
        }
        failuresInARow = 0;
        if (filling) await noteTry(uwork.id, updatedWork.currentChapter, updatedWork.chapters.length);
        await tellOfNew(uwork, updatedWork);
      } catch (error) {
        // A backup was restored: the works checked here were those of the library before.
        if (error instanceof LibraryReplacedError) throw error;
        console.log(forLog(error));
        errorWork.push(uwork);
        // A pause AO3 asked for ends the run at once; a work that is gone (404, 410)
        // is that work alone; anything else is AO3 or the network failing.
        const kind = failureKind(error, isPause);
        if (filling && isAboutWork(error, kind)) await noteFailedFill();
        if (kind === 'pause') failuresInARow = MAX_FAILURES_IN_A_ROW;
        else if (kind === 'ao3') failuresInARow++;
        if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
          stoppedEarly = true;
          errorWork.push(...toUpdate.slice(i + 1));
          break;
        }
      }
    }

    await notifee.cancelNotification('scanning_progress');
    // Not where AO3 or the network failed at the end: works are left unchecked.
    if (!stoppedEarly && failuresInARow === 0) await updateJsonSettings({ lastCheck: Date.now() });

    // The reader's own opening can have stored new chapters of a work that this check failed for, or did not get to. For
    // the next one they are old.
    for (const uwork of errorWork) {
      try {
        const chapters = await chapterDAO.getChaptersForWork(uwork.id);
        const before = chaptersBefore.get(uwork.id);
        if (!(chapters.length > uwork.currentChapter) && chapters.every(({ id }) => before.has(id))) continue;
        await tellOfNew(uwork, { ...(await workDAO.get(uwork.id)), chapters });
      } catch (error) {
        if (error instanceof LibraryReplacedError) throw error;
        console.log(forLog(error));
      }
    }

    if (updatedWorks.length > 0) {
      if (useCompactNotification) {
        await notify({
          id: 'updateComplete',
          title: i18n.t('notification_update_done'),
          body: i18n.t('notification_updates_found', { n: updatedWorks.length }),
          android: {
            channelId,
            pressAction: { id: 'default' },
            style: {
              type: AndroidStyle.INBOX,
              lines: updatedWorks.map(w => w.title),
            },
          },
        });
      } else {
        await notify({
          id: 'group_summary',
          title: i18n.t('notification_updates_channel'),
          subtitle: i18n.t('notification_updates_found', { n: updatedWorks.length }),
          android: {
            channelId,
            groupSummary: true,
            groupId: 'library_updates',
            autoCancel: true,
            pressAction: { id: 'default' },
          },
        });
      }
    }

    if (errorWork.length > 0) {
      await notify({
        id: 'updateError',
        title: i18n.t('notification_update_issues'),
        body: i18n.t(
          stoppedEarly ? 'notification_update_stopped' : 'notification_update_failed',
          { n: errorWork.length },
        ),
        android: {
          channelId,
          style: {
            type: AndroidStyle.INBOX,
            lines: errorWork.map(w => w.title),
          },
        },
      });
    }
  } catch (error) {
    if (error instanceof LibraryReplacedError) await notifee.cancelNotification('scanning_progress');
    console.log('[LibraryScheduler] Task error:', forLog(error));
  }
};

// The fetch saves the work, unless the answer is older than what is stored by now.
export async function updateWork(workId, workDAO, chapterDAO, settings) {
  return fetchWorkFromWorkID(workId, workDAO, chapterDAO, true, settings.downloadOnUpdate, true, { rethrow: true });
}
