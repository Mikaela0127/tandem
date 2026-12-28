import { DeviceEventEmitter } from 'react-native';
import { moveDownloaded } from '../downloads/Downloader';
import { renameDownload } from '../downloads/DownloadQueue';
import { moveChapter } from '../translation/cache';
import { translationCache } from '../translation/cacheDb';
import { renameStopped } from '../translation/stoppedChapters';
import { onceOnly, onlyChapterId } from './chapterIds';
import { forLog } from '../web/hideFromLog';

/**
 * For a work of several chapters: what was saved while it had one goes with that one, its translation
 * and whether that is stopped, its downloaded text and a download it waits for. Its place does so in syncChaptersForWork. Nothing
 * here may keep the work from being saved. An open page of the work is told, because it can have the
 * old id.
 */
export async function keepOnlyChapter(workId, chapters) {
  const chapter = onceOnly(workId, chapters);
  if (!chapter) return;
  const only = onlyChapterId(workId);
  try {
    await moveChapter(await translationCache(), workId, only, chapter.id);
  } catch (error) {
    console.error('Error keeping the translation of an only chapter:', forLog(error));
  }
  await renameStopped(workId, only, chapter.id);
  try {
    await moveDownloaded(workId, only, chapter.id);
  } catch (error) {
    console.error('Error keeping the text of an only chapter:', forLog(error));
  }
  try {
    // After the text: with that there nothing is asked of AO3.
    await renameDownload(workId, only, chapter.id);
  } catch (error) {
    console.error('Error keeping the waiting download of an only chapter:', forLog(error));
  }
  DeviceEventEmitter.emit('chapters_named', { workId });
}

/** The same at the start, for the works whose places have moved when the library was opened. */
export async function keepOnlyChapters(moved) {
  for (const { workId, id } of moved) await keepOnlyChapter(workId, [{ id }]);
}
